import { expect, test } from "@playwright/test";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { ensureEmailDispatchRegistered } from "@/app/_lib/email-dispatch-bootstrap";
import { createReply, createTopic } from "@/modules/discussion";
import { bootstrapEmailDomainAllowlist, registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { processIdempotentWorkerJob } from "@/worker/jobs";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();
ensureEmailDispatchRegistered();

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing");
  return decodeURIComponent(m[1]);
}

test.describe("T22 HelloPit V1 关键路径真实浏览器 Playwright E2E 验收", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  let server: RunningNextServer;
  let seller!: { accountId: number; publicId: string; username: string; email: string };
  let reader!: { accountId: number; publicId: string; username: string; email: string };
  let multiPageTopicId = "";
  let sseTopicId = "";
  let tradeTopicId = "";

  async function cleanup() {
    await pool.query("DELETE FROM processed_jobs WHERE queue_name = 'e2e-t22-outbox'");
    await pool.query("DELETE FROM system_configs WHERE key = 'identity.registration_policy'");
    await pool.query(
      "DELETE FROM notifications WHERE recipient_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'e2e_t22_%')"
    );
    await pool.query(
      "DELETE FROM outbox_events WHERE payload->>'topicPublicId' IN (SELECT public_id FROM topics WHERE title LIKE '[E2E]%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'e2e-t22-%'");
    await pool.query(
      "DELETE FROM media_assets WHERE uploader_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'e2e_t22_%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[E2E]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'e2e_t22_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'e2e-t22-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'e2e-t22-%'");
    const keys = [
      ...(await redis.keys("*10.221.*")),
      ...(await redis.keys("*e2e_t22_*")),
      ...(await redis.keys("hp:cache:topic:*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  async function createVerifiedUser(username: string, trustLevel: number) {
    const email = `${username}@example.com`;
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter },
      {
        email,
        username,
        password: "Password!234",
        turnstileToken: "pass",
        remoteIp: "10.221.0.1",
      }
    );
    const mail = mailAdapter.sentMessages.filter((m) => m.to === email).at(-1)!;
    await verifyEmailWithToken({ db }, { token: extractToken(mail.text) });
    await db
      .update(accounts)
      .set({ trustLevel })
      .where(eq(accounts.publicId, reg.user.publicId));

    const row = (
      await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(eq(accounts.publicId, reg.user.publicId))
        .limit(1)
    )[0]!;

    return {
      accountId: row.id,
      publicId: reg.user.publicId,
      username,
      email,
    };
  }

  test.beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "e2e-v1",
        reason: "Ensure example.com allowlisted for V1 Playwright E2E",
        source: "test_setup",
      }
    ).catch(() => undefined);

    await seedTaxonomy(db, {
      tabs: [{ slug: "e2e-t22-tab", name: "E2E体验频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "e2e-t22-tab",
          slug: "e2e-t22-dev",
          name: "E2E技术讨论",
          isTradeEnabled: false,
          sortOrder: 1,
        },
        {
          tabSlug: "e2e-t22-tab",
          slug: "e2e-t22-trade",
          name: "E2E交易区",
          isTradeEnabled: true,
          sortOrder: 2,
        },
      ],
    });

    seller = await createVerifiedUser("e2e_t22_seller", 3);
    reader = await createVerifiedUser("e2e_t22_reader", 1);

    // 预置 1：跨页 #楼层 锚点定位 Topic（3 层回复，第 3 层引用 #1）
    const multiTopic = await createTopic(
      {
        db,
        redis,
        appUrl: "http://127.0.0.1:3000",
        mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
      },
      {
        authorAccountId: seller.accountId,
        authorTrustLevel: 3,
        nodeSlug: "e2e-t22-dev",
        title: "[E2E] 跨页楼层引用与锚点跳转验证贴",
        bodyMarkdown: "验证分页与楼层锚点机制。",
      }
    );
    multiPageTopicId = multiTopic.publicId;

    await createReply(
      { db, redis, appUrl: "http://127.0.0.1:3000", replySelfBumpCooldownMinutes: 0 },
      {
        topicPublicId: multiPageTopicId,
        authorAccountId: reader.accountId,
        authorTrustLevel: 1,
        bodyMarkdown: "这里是第一页的一楼关键基准结论。",
      }
    );
    await createReply(
      { db, redis, appUrl: "http://127.0.0.1:3000", replySelfBumpCooldownMinutes: 0 },
      {
        topicPublicId: multiPageTopicId,
        authorAccountId: seller.accountId,
        authorTrustLevel: 3,
        bodyMarkdown: "第二楼占位讨论内容。",
      }
    );
    await createReply(
      { db, redis, appUrl: "http://127.0.0.1:3000", replySelfBumpCooldownMinutes: 0 },
      {
        topicPublicId: multiPageTopicId,
        authorAccountId: reader.accountId,
        authorTrustLevel: 1,
        bodyMarkdown: "第三楼引用 #1 请浮层预览后跳回第一页。",
      }
    );

    // 预置 2：长内容 Topic（用于测试 SSE 提示不破坏页面滚动条）
    const sseTopic = await createTopic(
      {
        db,
        redis,
        appUrl: "http://127.0.0.1:3000",
        mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
      },
      {
        authorAccountId: seller.accountId,
        authorTrustLevel: 3,
        nodeSlug: "e2e-t22-dev",
        title: "[E2E] SSE 实时提示不打断阅读位置验证贴",
        bodyMarkdown: Array.from(
          { length: 24 },
          (_, i) => `第 ${i + 1} 段长篇技术讨论内容，用于撑开页面垂直高度以测试滚动稳定性。`
        ).join("\n\n"),
      }
    );
    sseTopicId = sseTopic.publicId;

    // 预置 3：Trade Topic（供卖家状态流转与买家个人 Ignore 切换测试）
    const tradeTopic = await createTopic(
      {
        db,
        redis,
        appUrl: "http://127.0.0.1:3000",
        mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
      },
      {
        authorAccountId: seller.accountId,
        authorTrustLevel: 3,
        nodeSlug: "e2e-t22-trade",
        title: "[E2E] 出售一台闲置测试机器",
        bodyMarkdown: "可切换成交状态并支持个人 Ignore 测试。",
        trade: {
          tradeKind: "sell",
          priceAmount: "1999",
          currency: "CNY",
          isNegotiable: false,
          contactInfo: "e2e-contact@example.com",
          contactVisibility: "member",
        },
      }
    );
    tradeTopicId = tradeTopic.publicId;

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
    });
  });

  test.afterAll(async () => {
    await server?.stop();
    await cleanup();
    await redis.quit();
    await pool.end();
  });

  test("1. SSR 首屏、SPA 导航、亮暗主题持久化与键盘快捷键 (/, j)", async ({ page }) => {
    await page.goto(`${server.baseUrl}/`);
    await expect(
      page
        .getByRole("main")
        .getByRole("link", { name: multiPageTopicId ? "[E2E] 跨页楼层引用与锚点跳转验证贴" : "" })
    ).toBeVisible();

    // SPA 软导航进入 Node 视图
    await page.getByRole("link", { name: "E2E技术讨论" }).first().click();
    await expect(page).toHaveURL(/\/n\/e2e-t22-dev/);
    await expect(page.getByText("[E2E] 跨页楼层引用与锚点跳转验证贴")).toBeVisible();

    // 亮暗主题切换及刷新持久化
    await page.getByTestId("theme-toggle").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);

    // 快捷键 "/" 聚焦搜索框 & "j" 高亮首条 Topic
    await page.keyboard.press("/");
    await expect(page.locator("[data-shortcut-search]")).toBeFocused();
    await page.locator("[data-shortcut-search]").blur();
    await page.keyboard.press("j");
    await expect(page.locator("[data-topic-row]").first()).toHaveAttribute(
      "data-shortcut-active",
      "true"
    );
  });

  test("2. 登录、/new 真实 PNG 上传并发布 Topic、跨页 #1 浮层预览与跨页锚点跳转", async ({
    page,
  }) => {
    // 浏览器真实登录
    await page.goto(`${server.baseUrl}/login`);
    await page.fill("#login-email", seller.email);
    await page.fill("#login-password", "Password!234");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`);

    // 进入 /new 上传真实 PNG 图片后发布 Topic
    await page.goto(`${server.baseUrl}/new?node=e2e-t22-dev`);
    const pngBuffer = await sharp({
      create: { width: 24, height: 24, channels: 3, background: { r: 20, g: 180, b: 90 } },
    })
      .png()
      .toBuffer();

    await page.locator('input[type="file"][accept*="image/png"]').setInputFiles({
      name: "e2e-screenshot.png",
      mimeType: "image/png",
      buffer: pngBuffer,
    });

    await expect(page.locator("#topic-body")).toHaveValue(/!\[图片\]\(https:\/\/cdn\.hellopit\.invalid\//);
    await page.fill("#topic-title", "[E2E] 浏览器真实上传图片发布话题");
    await page.getByRole("button", { name: "发布主题" }).click();
    await expect(page).toHaveURL(/\/t\/[a-z0-9]{12}/);
    await expect(page.getByRole("heading", { name: "[E2E] 浏览器真实上传图片发布话题" })).toBeVisible();

    // 跨页 #1 引用浮层预览并跳转至第 1 页 #reply-1
    await page.goto(
      `${server.baseUrl}/t/${encodeURIComponent(multiPageTopicId)}?page=2&pageSize=2`
    );
    await expect(page.locator("#reply-3")).toBeVisible();
    await page.locator('[data-floor-ref="1"]').first().click();

    const dialog = page.getByRole("dialog", { name: "引用上下文浮层预览" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("这里是第一页的一楼关键基准结论");

    await dialog.getByRole("button", { name: "跳转至 #1" }).click();
    await expect(page).toHaveURL(/page=1.*#reply-1/);
    await expect(page.locator("#reply-1")).toBeVisible();
  });

  test("3. SSE 实时提示「有 N 条新回复，点击加载」不破坏阅读滚动位置，点击后再拉取", async ({
    page,
  }) => {
    await page.goto(`${server.baseUrl}/login`);
    await page.fill("#login-email", reader.email);
    await page.fill("#login-password", "Password!234");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`);

    await page.goto(`${server.baseUrl}/t/${encodeURIComponent(sseTopicId)}`);
    await page.waitForTimeout(400);

    // 向下滚动模拟用户正在阅读长文
    const scrolledY = await page.evaluate(() => {
      window.scrollTo(0, 260);
      return window.scrollY;
    });
    expect(scrolledY).toBeGreaterThan(100);

    // 另一名成员回复并投递 Outbox -> Redis Pub/Sub -> Browser EventSource
    const liveReplyMarker = "E2E_LIVE_SSE_REPLY_BODY_991";
    await createReply(
      { db, redis, appUrl: server.baseUrl, replySelfBumpCooldownMinutes: 0 },
      {
        topicPublicId: sseTopicId,
        authorAccountId: seller.accountId,
        authorTrustLevel: 3,
        bodyMarkdown: liveReplyMarker,
      }
    );
    const pendingEvents = await db.execute<{
      id: number;
      event_type: string;
      idempotency_key: string;
      payload: Record<string, unknown>;
    }>(sql`
      SELECT id, event_type, idempotency_key, payload
      FROM outbox_events
      WHERE payload->>'topicPublicId' = ${sseTopicId} AND status = 'pending'
      ORDER BY id ASC
    `);
    for (const evt of pendingEvents.rows) {
      await processIdempotentWorkerJob(
        db,
        "e2e-t22-outbox",
        `e2e-${evt.id}-${evt.idempotency_key}`,
        evt.event_type,
        evt.payload,
        { redis }
      );
      await pool.query(
        "UPDATE outbox_events SET status = 'dispatched', processed_at = NOW() WHERE id = $1",
        [evt.id]
      );
    }

    const loadNewBtn = page.getByRole("button", { name: /有 \d+ 条新回复，点击加载/ });
    await expect(loadNewBtn).toBeVisible({ timeout: 10_000 });

    // 未点击前正文不可自动插入，且页面滚动条位置保持不动
    await expect(page.getByText(liveReplyMarker)).toHaveCount(0);
    const currentScrollY = await page.evaluate(() => window.scrollY);
    expect(Math.abs(currentScrollY - scrolledY)).toBeLessThanOrEqual(2);

    // 点击提示条加载新回复
    await loadNewBtn.click();
    await expect(page.getByText(liveReplyMarker)).toBeVisible();
  });

  test("4. Trade Topic 状态流转与个人 Ignore 主题隔离切换", async ({ page, browser }) => {
    // 卖家将 Trade Topic 标记为已成交再重新激活
    await page.goto(`${server.baseUrl}/login`);
    await page.fill("#login-email", seller.email);
    await page.fill("#login-password", "Password!234");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`);

    await page.goto(`${server.baseUrl}/t/${encodeURIComponent(tradeTopicId)}`);
    await page.getByRole("button", { name: "标记为已成交" }).click();
    await expect(page.getByText("状态：已成交")).toBeVisible();

    await page.getByRole("button", { name: "重新激活（不顶帖）" }).click();
    await expect(page.getByText("状态：进行中")).toBeVisible();

    // 买家使用独立浏览器上下文登录并执行个人 Ignore -> 首页列表隐藏 -> 取消忽略 -> 首页恢复
    const buyerContext = await browser.newContext();
    const buyerPage = await buyerContext.newPage();
    try {
      await buyerPage.goto(`${server.baseUrl}/login`);
      await buyerPage.fill("#login-email", reader.email);
      await buyerPage.fill("#login-password", "Password!234");
      await buyerPage.getByRole("button", { name: "登录" }).click();
      await expect(buyerPage).toHaveURL(`${server.baseUrl}/`);

      await buyerPage.goto(`${server.baseUrl}/t/${encodeURIComponent(tradeTopicId)}`);
      await buyerPage.getByRole("button", { name: "忽略此主题" }).click();
      await expect(buyerPage.getByRole("button", { name: "取消忽略" })).toBeVisible();

      await buyerPage.goto(`${server.baseUrl}/`);
      await expect(buyerPage.getByText("[E2E] 出售一台闲置测试机器")).toHaveCount(0);

      await buyerPage.goto(`${server.baseUrl}/t/${encodeURIComponent(tradeTopicId)}`);
      await buyerPage.getByRole("button", { name: "取消忽略" }).click();
      await expect(buyerPage.getByRole("button", { name: "忽略此主题" })).toBeVisible();

      await buyerPage.goto(`${server.baseUrl}/`);
      await expect(buyerPage.getByRole("main").getByText("[E2E] 出售一台闲置测试机器")).toBeVisible();
    } finally {
      await buyerContext.close();
    }
  });

  test("5. 移动端响应式视口（390x844）无横向溢出且核心导航可见", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${server.baseUrl}/`);

    const overflowHome = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflowHome).toBe(false);
    await expect(page.getByRole("banner").getByRole("link", { name: /HelloPit/ })).toBeVisible();

    await page.goto(`${server.baseUrl}/t/${encodeURIComponent(multiPageTopicId)}`);
    const overflowTopic = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflowTopic).toBe(false);
    await expect(page.getByRole("heading", { name: "[E2E] 跨页楼层引用与锚点跳转验证贴" })).toBeVisible();
  });
});
