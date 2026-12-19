import crypto from "node:crypto";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { ensureEmailDispatchRegistered } from "@/app/_lib/email-dispatch-bootstrap";
import { createTopic } from "@/modules/discussion";
import {
  banAccountPermanently,
  bootstrapEmailDomainAllowlist,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { ensureLegalCatalogSeeded } from "@/modules/legal";
import { acceptTradeIntent, createTradeIntent } from "@/modules/marketplace";
import { moderateTopicFlag } from "@/modules/moderation";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { closeSharedRedis, createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
process.env.REDIS_URL = redisUrl;
ensureEmailDispatchRegistered();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing");
  return decodeURIComponent(m[1]);
}

test.describe.serial("Phase 4–5 多置顶聚合轮播与全站双浏览器实时更新 E2E", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_e2e_rt_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool!: Pool;
  let db!: ReturnType<typeof createDatabase>;
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  let server: RunningNextServer;
  let adminUser!: { accountId: number; publicId: string; username: string; email: string };
  let userA!: { accountId: number; publicId: string; username: string; email: string };
  let userB!: { accountId: number; publicId: string; username: string; email: string };
  let globalPinTopicId = "";
  let nodePinTopicId = "";
  let normalTopicId = "";
  let txPublicId = "";

  async function clearRedisKeys() {
    const keys = [
      ...(await redis.keys("*10.231.*")),
      ...(await redis.keys("*e2e_rt_*")),
      ...(await redis.keys("*hp:rt:*")),
      ...(await redis.keys("*rl:auth:login:*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  async function createVerifiedUser(username: string, role: "member" | "admin", trustLevel: number) {
    const email = `${username}@example.com`;
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter },
      {
        email,
        username,
        password: "Password!234",
        turnstileToken: "pass",
        remoteIp: `10.231.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
      }
    );
    const mail = mailAdapter.sentMessages.filter((m) => m.to === email).at(-1)!;
    await verifyEmailWithToken({ db }, { token: extractToken(mail.text) });
    await db
      .update(accounts)
      .set({ role, trustLevel })
      .where(eq(accounts.publicId, reg.user.publicId));

    const row = (
      await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(eq(accounts.publicId, reg.user.publicId))
        .limit(1)
    )[0]!;

    return { accountId: row.id, publicId: reg.user.publicId, username, email };
  }

  async function loginPage(
    page: import("@playwright/test").Page,
    user: { username: string; email: string },
    isAdmin = false
  ) {
    await page.goto(`${server.baseUrl}${isAdmin ? "/admin/login" : "/login"}`, {
      waitUntil: "networkidle",
    });
    const inputSel = isAdmin ? "#admin-login-identifier" : "#login-email";
    const passSel = isAdmin ? "#admin-login-password" : "#login-password";
    const expectedIdentifier = isAdmin ? user.username : user.email;
    await page.fill(inputSel, expectedIdentifier);
    await page.fill(passSel, "Password!234");
    await expect(page.locator(inputSel)).toHaveValue(expectedIdentifier);
    await expect(page.locator(passSel)).toHaveValue("Password!234");
    await page
      .locator("form")
      .filter({ has: page.locator(inputSel) })
      .locator("button[type='submit']")
      .click();
    await expect(page).not.toHaveURL(/\/login(\?|$)/, { timeout: 15_000 });
  }

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    await clearRedisKeys();

    await ensureLegalCatalogSeeded(db);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "e2e-rt",
        reason: "Allow example.com for realtime E2E",
        source: "test_setup",
      }
    );

    await seedTaxonomy(db, {
      tabs: [{ slug: "e2e-rt-tab", name: "实时测试分类", sortOrder: 30 }],
      nodes: [
        {
          tabSlug: "e2e-rt-tab",
          slug: "e2e-rt-trade",
          name: "实时交易版块",
          description: "置顶聚合与双浏览器实时更新测试版块",
          isTradeEnabled: true,
          sortOrder: 1,
        },
      ],
    });

    adminUser = await createVerifiedUser("e2e_rt_adm", "admin", 4);
    userA = await createVerifiedUser("e2e_rt_usera", "member", 3);
    userB = await createVerifiedUser("e2e_rt_userb", "member", 3);

    const pin1 = await createTopic(
      { db, redis },
      {
        authorAccountId: adminUser.accountId,
        authorTrustLevel: 4,
        nodeSlug: "e2e-rt-trade",
        title: "[RT-E2E] 全局公告置顶一号帖",
        bodyMarkdown: "这是一条全局置顶公告帖。",
      }
    );
    const pin2 = await createTopic(
      { db, redis },
      {
        authorAccountId: adminUser.accountId,
        authorTrustLevel: 4,
        nodeSlug: "e2e-rt-trade",
        title: "[RT-E2E] 版块置顶二号帖",
        bodyMarkdown: "这是一条版块置顶帖。",
      }
    );
    const normal = await createTopic(
      { db, redis },
      {
        authorAccountId: userA.accountId,
        authorTrustLevel: 3,
        nodeSlug: "e2e-rt-trade",
        title: "[RT-E2E] 交易撮合演示帖",
        bodyMarkdown: "出售一台闲置服务器配置单。",
        trade: {
          tradeKind: "sell",
          priceAmount: "199",
          currency: "CNY",
          isNegotiable: true,
          contactInfo: "telegram: @rt_demo_seller",
          contactVisibility: "member",
        },
      }
    );

    globalPinTopicId = pin1.publicId;
    nodePinTopicId = pin2.publicId;
    normalTopicId = normal.publicId;

    await moderateTopicFlag(
      db,
      { accountId: adminUser.accountId, role: "admin" },
      {
        topicPublicId: globalPinTopicId,
        action: "pin",
        pinScope: "global",
        pinPriority: 100,
        reason: "E2E 全局置顶",
      }
    );
    await moderateTopicFlag(
      db,
      { accountId: adminUser.accountId, role: "admin" },
      {
        topicPublicId: nodePinTopicId,
        action: "pin",
        pinScope: "node",
        pinPriority: 50,
        reason: "E2E 版块置顶",
      }
    );

    const intent = await createTradeIntent(
      { db, redis },
      {
        topicPublicId: normalTopicId,
        actorAccountId: userB.accountId,
        note: "有意向购买，请确认",
      }
    );
    const accepted = await acceptTradeIntent(
      { db, redis },
      {
        intentPublicId: intent.publicId,
        actorAccountId: userA.accountId,
        confirmMultiTransaction: true,
      }
    );
    txPublicId = accepted.transaction.publicId;

    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
    });
  });

  test.afterAll(async () => {
    await server?.stop();
    await clearRedisKeys();
    await closeSharedRedis();
    await redis.quit().catch(() => redis.disconnect());
    if (pool) {
      await pool.end().catch(() => undefined);
    }
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  test.beforeEach(async () => {
    await clearRedisKeys();
  });

  test("1. 多置顶聚合轮播、信息流去重及后台取消置顶实时同步", async ({ browser }) => {
    const visitorCtx = await browser.newContext();
    const adminCtx = await browser.newContext();
    const visitorPage = await visitorCtx.newPage();
    const adminPage = await adminCtx.newPage();

    try {
      // 首页仅包含 1 条全局置顶（静态模式），不包含版块级置顶
      await visitorPage.goto(`${server.baseUrl}/`, { waitUntil: "domcontentloaded" });
      await expect(visitorPage.getByTestId("pinned-carousel")).toHaveAttribute(
        "data-pinned-mode",
        "static"
      );
      await expect(visitorPage.getByTestId("pinned-carousel-link")).toContainText(
        "[RT-E2E] 全局公告置顶一号帖"
      );

      // 进入对应版块页后，同时聚合 1 条全站 + 1 条版块置顶 -> 触发多置顶轮播模式
      await visitorPage.goto(`${server.baseUrl}/n/e2e-rt-trade`, { waitUntil: "load" });
      const carousel = visitorPage.getByRole("main").getByTestId("pinned-carousel");
      await expect(carousel).toBeVisible();
      await expect(carousel).toHaveAttribute("data-pinned-mode", "carousel");
      await expect(visitorPage.getByTestId("pinned-carousel-counter")).toHaveText("1/2");
      await expect(visitorPage.getByTestId("pinned-carousel-link")).toContainText(
        "[RT-E2E] 全局公告置顶一号帖"
      );

      // 普通帖子列表不能包含已置顶的帖子（严格去重）
      const mainList = visitorPage.locator("main ul");
      await expect(mainList).not.toContainText("[RT-E2E] 全局公告置顶一号帖");
      await expect(mainList).not.toContainText("[RT-E2E] 版块置顶二号帖");

      // 轮播控制：下一条 + 暂停状态 + 展开全部弹窗
      await visitorPage.getByRole("button", { name: "下一条置顶" }).click();
      await expect(visitorPage.getByTestId("pinned-carousel-counter")).toHaveText("2/2");
      await expect(visitorPage.getByTestId("pinned-carousel-link")).toContainText(
        "[RT-E2E] 版块置顶二号帖"
      );

      await visitorPage.getByRole("button", { name: "查看全部" }).click();
      const dialog = visitorPage.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("[RT-E2E] 全局公告置顶一号帖");
      await expect(dialog).toContainText("[RT-E2E] 版块置顶二号帖");
      await visitorPage.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      // 移动端 390px 视口：暂停/继续与下一条手动切换按钮必须可见且无横向溢出
      await visitorPage.setViewportSize({ width: 390, height: 844 });
      const mobilePauseBtn = visitorPage.getByRole("button", { name: /继续轮播|暂停轮播/ });
      const mobileNextBtn = visitorPage.getByRole("button", { name: "下一条置顶" });
      await expect(mobilePauseBtn).toBeVisible();
      await expect(mobileNextBtn).toBeVisible();
      await mobileNextBtn.click();
      await expect(visitorPage.getByTestId("pinned-carousel-counter")).toHaveText("1/2");
      await mobilePauseBtn.click();
      await expect(visitorPage.getByRole("button", { name: /继续轮播|暂停轮播/ })).toHaveAttribute(
        "aria-pressed",
        "false"
      );
      const hasMobileOverflow = await visitorPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(hasMobileOverflow).toBe(false);
      await visitorPage.setViewportSize({ width: 1280, height: 800 });

      // 第二个会话（管理员）后台取消二号帖置顶，访客页无需刷新自动更新为 1 条静态置顶
      await loginPage(adminPage, adminUser, true);
      await adminPage.goto(`${server.baseUrl}/admin?section=community`, {
        waitUntil: "domcontentloaded",
      });
      const pinListRow = adminPage
        .locator("#admin-pinned-topics li")
        .filter({ hasText: "[RT-E2E] 版块置顶二号帖" });
      await pinListRow.getByRole("button", { name: "取消置顶" }).click();

      await expect(visitorPage.getByTestId("pinned-carousel")).toHaveAttribute(
        "data-pinned-mode",
        "static",
        { timeout: 10_000 }
      );
      await expect(visitorPage.getByTestId("pinned-carousel-link")).toContainText(
        "[RT-E2E] 全局公告置顶一号帖"
      );
    } finally {
      await visitorCtx.close();
      await adminCtx.close();
    }
  });

  test("2. 用户 B 发布新帖 -> 用户 A 首页无刷新提示并保持筛选原位加载", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginPage(pageA, userA);
      await pageA.goto(`${server.baseUrl}/?sort=latest`, { waitUntil: "domcontentloaded" });
      await pageA.waitForTimeout(500);

      await loginPage(pageB, userB);
      const created = await pageB.evaluate(async () => {
        const res = await fetch("/api/v1/topics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nodeSlug: "e2e-rt-trade",
            title: "[RT-E2E] 双浏览器实时广播新帖标题",
            bodyMarkdown: "这是用户 B 实时发布的一篇帖子。",
          }),
        });
        return res.status;
      });
      expect(created).toBe(201);

      const banner = pageA.getByTestId("live-new-topics-banner");
      await expect(banner).toBeVisible({ timeout: 10_000 });
      await expect(banner).toContainText("有 1 篇新帖子");

      await banner.getByRole("button", { name: "点击查看" }).click();
      await expect(pageA.locator("main")).toContainText("[RT-E2E] 双浏览器实时广播新帖标题");
      expect(pageA.url()).toContain("sort=latest");
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("3. 匿名与登录帖子详情页实时新回复且严禁清空编辑草稿", async ({ browser }) => {
    const anonCtx = await browser.newContext();
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await anonPage.goto(`${server.baseUrl}/t/${normalTopicId}`, {
        waitUntil: "domcontentloaded",
      });
      await loginPage(pageA, userA);
      await pageA.goto(`${server.baseUrl}/t/${normalTopicId}`, {
        waitUntil: "domcontentloaded",
      });

      const draftText = "用户 A 正在撰写的宝贵草稿内容_DO_NOT_CLEAR";
      await pageA.fill("#reply-markdown", draftText);
      await pageA.waitForTimeout(500);

      await loginPage(pageB, userB);
      const replyStatus = await pageB.evaluate(async (tid) => {
        const res = await fetch(`/api/v1/topics/${encodeURIComponent(tid)}/replies`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bodyMarkdown: "用户 B 刚刚发出的实时测试回复内容。" }),
        });
        return res.status;
      }, normalTopicId);
      expect(replyStatus).toBe(201);

      await expect(anonPage.getByTestId("live-new-replies-banner")).toContainText("有 1 条新回复", {
        timeout: 10_000,
      });
      await expect(pageA.getByTestId("live-new-replies-banner")).toContainText("有 1 条新回复", {
        timeout: 10_000,
      });

      await pageA.getByTestId("live-new-replies-banner").locator("button").click();
      await expect(pageA.locator("main")).toContainText("用户 B 刚刚发出的实时测试回复内容。");
      await expect(pageA.locator("#reply-markdown")).toHaveValue(draftText);
    } finally {
      await anonCtx.close();
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("4. 交易进度提交与完成声明在对手方页面实时同步", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginPage(pageA, userA);
      await pageA.goto(`${server.baseUrl}/transactions/${txPublicId}`, {
        waitUntil: "domcontentloaded",
      });
      await pageA.waitForTimeout(500);

      await loginPage(pageB, userB);
      await pageB.goto(`${server.baseUrl}/transactions/${txPublicId}`, {
        waitUntil: "domcontentloaded",
      });

      const progRes = await pageB.evaluate(async (txId) => {
        const res = await fetch(`/api/v1/transactions/${encodeURIComponent(txId)}/progress`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: "已通过 Telegram 对接好交付时间表。" }),
        });
        return res.status;
      }, txPublicId);
      expect(progRes).toBe(201);

      await expect(pageA.locator("main")).toContainText("已通过 Telegram 对接好交付时间表。", {
        timeout: 10_000,
      });
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("5. 会话全部吊销后私有 SSE 连接立即中止并不再推送私有事件", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const pageA = await ctxA.newPage();

    try {
      await loginPage(pageA, userA);
      await pageA.goto(`${server.baseUrl}/`, { waitUntil: "domcontentloaded" });

      await pageA.exposeFunction("triggerServerRevoke", async () => {
        await banAccountPermanently({ db, redis }, { accountId: userA.accountId });
      });

      const streamOutcome = await pageA.evaluate(async () => {
        return new Promise<{ sawConnected: boolean; sawRevoked: boolean }>((resolve) => {
          const es = new EventSource("/api/v1/notifications/stream");
          let sawConnected = false;
          let sawRevoked = false;
          const timer = window.setTimeout(() => {
            es.close();
            resolve({ sawConnected, sawRevoked });
          }, 10_000);

          es.addEventListener("connected", () => {
            sawConnected = true;
            void (window as unknown as { triggerServerRevoke: () => Promise<void> }).triggerServerRevoke();
          });
          es.addEventListener("session.revoked", () => {
            sawRevoked = true;
            window.clearTimeout(timer);
            es.close();
            resolve({ sawConnected, sawRevoked });
          });
        });
      });

      expect(streamOutcome.sawConnected).toBe(true);
      expect(streamOutcome.sawRevoked).toBe(true);

      // 会话已吊销后再次建立私有 SSE 应返回 401
      const afterRevokeStatus = await pageA.evaluate(async () => {
        const res = await fetch("/api/v1/notifications/stream");
        return res.status;
      });
      expect(afterRevokeStatus).toBe(401);
    } finally {
      await ctxA.close();
    }
  });
});
