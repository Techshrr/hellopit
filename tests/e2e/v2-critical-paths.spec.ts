import crypto from "node:crypto";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { ensureEmailDispatchRegistered } from "@/app/_lib/email-dispatch-bootstrap";
import {
  bootstrapEmailDomainAllowlist,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import { issueUnsubscribeToken } from "@/modules/notification";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
ensureEmailDispatchRegistered();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractToken(text: string): string {
  const m = /(?:token|inviteToken)=([A-Za-z0-9._%-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing in email");
  return decodeURIComponent(m[1]);
}

test.describe.serial("V2-T19 HelloPit V2 关键路径桌面与移动端真实浏览器 Playwright E2E 回归", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_e2e_v2_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool!: Pool;
  let db!: ReturnType<typeof createDatabase>;
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const shortKey = Date.now().toString(36).slice(-5);

  let server: RunningNextServer;
  let adminUser!: { accountId: number; publicId: string; username: string; email: string };
  let merchantOwner!: { accountId: number; publicId: string; username: string; email: string };
  let buyerUser!: { accountId: number; publicId: string; username: string; email: string };

  const merchantSlug = `e2e-shop-${shortKey}`;
  let tradeTopicUrl = "";
  let transactionUrl = "";

  async function createVerifiedUser(
    prefix: string,
    role: "member" | "admin" = "member",
    trustLevel = 0
  ) {
    const username = `e2v_${prefix}_${shortKey}`;
    const email = `${username}@example.com`;
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter },
      {
        email,
        username,
        password: "Password!234",
        turnstileToken: "ok",
        remoteIp: `10.222.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
      }
    );
    const mail = mailAdapter.sentMessages.filter((m) => m.to === email).at(-1)!;
    await verifyEmailWithToken({ db }, { token: extractToken(mail.text) });
    const row = await pool.query<{ id: number }>(
      `UPDATE accounts SET residence_country_code = 'JP', role = $1, trust_level = $2
       WHERE public_id = $3 RETURNING id`,
      [role, trustLevel, reg.user.publicId]
    );
    return {
      accountId: row.rows[0]!.id,
      publicId: reg.user.publicId,
      username,
      email,
    };
  }

  async function clearLoginRateLimits() {
    const keys = [
      ...(await redis.keys("*rl:auth:login:*")),
      ...(await redis.keys("*10.222.*")),
    ];
    if (keys.length > 0) await redis.del(...keys);
  }

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    await clearLoginRateLimits();

    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "e2e-v2",
        reason: "V2 Playwright E2E setup",
        source: "test_setup",
      }
    );
    await upsertJurisdictionPolicy(
      { db },
      {
        countryCode: "JP",
        individualMerchantEnabled: true,
        businessMerchantEnabled: true,
        tradeEnabled: true,
        minimumAge: 18,
        privacyRequestSlaDays: 30,
        notes: "V2 E2E JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "e2e-v2-tab", name: "E2E V2频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "e2e-v2-tab",
          slug: "e2e-v2-trade",
          name: "E2E V2交易区",
          isTradeEnabled: true,
          sortOrder: 1,
        },
      ],
    });

    adminUser = await createVerifiedUser("adm", "admin", 4);
    merchantOwner = await createVerifiedUser("own", "member", 0);
    buyerUser = await createVerifiedUser("buy", "member", 0);

    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
    });
  });

  test.afterAll(async () => {
    await server?.stop();
    await redis.quit().catch(() => redis.disconnect());
    await pool?.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  test.beforeEach(async () => {
    await clearLoginRateLimits();
  });

  test("1. 默认简体中文全站视图、移除语言切换器及页脚关于/帮助导航", async ({ page }) => {
    await page.goto(`${server.baseUrl}/`);
    await expect(page).toHaveURL(`${server.baseUrl}/`);
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await expect(page.getByTestId("locale-toggle")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "E2E V2交易区" }).first()).toBeVisible();

    await page.getByRole("link", { name: "关于 HelloPit" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/about`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.getByRole("contentinfo").getByRole("link", { name: "帮助中心" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/help`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("2. TL0 商家入驻创建、提交认证、Admin 后台审核通过后 TL0 双轨发布 Trade Topic", async ({
    page,
    browser,
  }) => {
    // TL0 merchantOwner 登录并进入 /merchants/new 创建商家草稿
    await page.goto(`${server.baseUrl}/login`);
    await page.fill("#login-email", merchantOwner.email);
    await page.fill("#login-password", "Password!234");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`);

    await page.goto(`${server.baseUrl}/merchants/new`);
    await page.getByTestId("merchant-reg-country-select").click();
    await page.getByRole("option", { name: /日本/ }).click();
    await page.getByPlaceholder("例如：极客云基础设施服务商").fill("E2E 极客优选商号");
    await page.getByPlaceholder("geek-cloud-host").fill(merchantSlug);
    await page.getByRole("button", { name: "创建商家主页并继续认证" }).click();
    await expect(page).toHaveURL(new RegExp(`/merchants/${merchantSlug}/manage`), {
      timeout: 15_000,
    });

    // 提交认证申请
    await page.getByPlaceholder("填写主体说明、业务背景或补充材料备注").fill("E2E 正式经营材料已提交");
    await page.getByRole("button", { name: "提交 / 重新提交认证申请" }).click();
    await expect(page.getByText(/已提交商家认证申请/)).toBeVisible({ timeout: 10_000 });

    // Admin 在独立浏览器上下文登录 /admin 审核通过
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    try {
      await adminPage.goto(`${server.baseUrl}/login`);
      await adminPage.fill("#login-email", adminUser.email);
      await adminPage.fill("#login-password", "Password!234");
      await adminPage.getByRole("button", { name: "登录" }).click();
      await expect(adminPage).toHaveURL(`${server.baseUrl}/`);

      await adminPage.goto(`${server.baseUrl}/admin?section=merchants`);
      await expect(adminPage.getByRole("heading", { name: "商家认证审核队列" })).toBeVisible();
      await adminPage.locator("#admin-merchant-applications").getByRole("button", { name: "选中审核" }).first().click();
      await adminPage
        .locator("#admin-merchant-applications")
        .getByPlaceholder("审核决定及理由说明（必填）")
        .fill("E2E 主体资质核验通过");
      await adminPage
        .locator("#admin-merchant-applications")
        .getByRole("button", { name: "提交商家审核结论" })
        .click();
      await expect(adminPage.getByText(/已审核商家申请/)).toBeVisible({ timeout: 10_000 });
    } finally {
      await adminCtx.close();
    }

    // TL0 merchantOwner 刷新 /new，无需 TL3 即可选择代表认证商家发布 Trade Topic
    await page.goto(`${server.baseUrl}/new?node=e2e-v2-trade`);
    const identitySelect = page.locator("select").filter({ hasText: "E2E 极客优选商号" });
    await expect(identitySelect).toBeVisible();
    await identitySelect.selectOption({ index: 1 });
    await page.getByLabel("作为交易帖发布").check();

    await page.fill("#topic-title", "[V2-E2E] 认证商家 TL0 双轨交易标的");
    await page.fill("#topic-body", "支持轻量交易建单、受控联系方式交换及双盲评价测试。");
    await page.getByPlaceholder("如 199.00").fill("199.00");
    await page.getByRole("button", { name: "发布帖子" }).click();

    await expect(page).toHaveURL(/\/t\/[a-z0-9]{12}/, { timeout: 15_000 });
    tradeTopicUrl = page.url();
    await expect(page.getByRole("heading", { name: "[V2-E2E] 认证商家 TL0 双轨交易标的" })).toBeVisible();
  });

  test("3. 完整端到端交易流：意向建单 -> 披露与撤回联系方式 -> 双方确认 Completed -> 双盲互评 -> 商家主页信誉与免责展示", async ({
    page,
    browser,
  }) => {
    // 买方浏览器上下文登录并在 Trade Topic 页面发起交易意向
    const buyerCtx = await browser.newContext();
    const buyerPage = await buyerCtx.newPage();

    try {
      await buyerPage.goto(`${server.baseUrl}/login`);
      await buyerPage.fill("#login-email", buyerUser.email);
      await buyerPage.fill("#login-password", "Password!234");
      await buyerPage.getByRole("button", { name: "登录" }).click();
      await expect(buyerPage).toHaveURL(`${server.baseUrl}/`);

      await buyerPage.goto(tradeTopicUrl);
      await buyerPage.getByRole("button", { name: "发起交易意向" }).click();
      await buyerPage
        .getByPlaceholder(/填写补充说明/)
        .fill("E2E 买方正式申请购买 1 份，请卖家通过");
      await buyerPage.getByRole("button", { name: "确认提交交易意向" }).click();
      await expect(buyerPage.getByText(/交易意向 .* 已提交/)).toBeVisible({ timeout: 10_000 });

      // 卖方（已登录 page）前往 /trade-intents 接受意向建单并进入交易工作台
      await page.goto(`${server.baseUrl}/login`);
      await page.fill("#login-email", merchantOwner.email);
      await page.fill("#login-password", "Password!234");
      await page.getByRole("button", { name: "登录" }).click();
      await expect(page).toHaveURL(`${server.baseUrl}/`);

      await page.goto(`${server.baseUrl}/trade-intents`);
      await page.getByRole("button", { name: "接受并建单" }).first().click();
      const txLink = page.getByRole("link", { name: /进入交易工作台：/ }).first();
      await expect(txLink).toBeVisible({ timeout: 10_000 });
      await txLink.click();
      await expect(page).toHaveURL(/\/transactions\/[a-z0-9]{12}/);
      transactionUrl = page.url();

      // 卖方授权披露两条联系方式，再撤回第一条；并追加进度备注；然后声明完成
      await page.getByPlaceholder("联系方式内容（如社交账号或邮箱）").fill("@e2e_temp_revoked");
      await page.getByRole("button", { name: "授权披露" }).click();
      await expect(page.getByText("@e2e_temp_revoked")).toBeVisible({ timeout: 10_000 });
      await page.getByRole("button", { name: "撤回授权" }).first().click();
      await expect(page.getByText("@e2e_temp_revoked")).toHaveCount(0);

      await page.getByPlaceholder("联系方式内容（如社交账号或邮箱）").fill("@e2e_live_tg_999");
      await page.getByRole("button", { name: "授权披露" }).click();
      await expect(page.getByText("@e2e_live_tg_999")).toBeVisible({ timeout: 10_000 });

      await page.getByPlaceholder(/补充当前交付/).fill("卖方已备货交付对接中");
      await page.getByRole("button", { name: "追加进度" }).click();
      await expect(page.getByText("卖方已备货交付对接中")).toBeVisible({ timeout: 10_000 });

      await page.getByRole("button", { name: "声明交易已完成" }).click();
      await expect(page.getByText("待确认完成", { exact: true })).toBeVisible({
        timeout: 10_000,
      });

      // 买方进入同一交易页：确认可见未撤回联系方式明文 -> 点击确认交易已完成（进入 Completed 后自动隐藏明文！）
      await buyerPage.goto(transactionUrl);
      await expect(buyerPage.getByText("@e2e_live_tg_999")).toBeVisible();
      await expect(buyerPage.getByText("@e2e_temp_revoked")).toHaveCount(0);
      await expect(buyerPage.getByText("卖方已备货交付对接中")).toBeVisible();

      await buyerPage.getByRole("button", { name: "确认交易已完成" }).click();
      await expect(buyerPage.getByText("交易结束后已自动隐藏联系方式")).toBeVisible({ timeout: 10_000 });
      await expect(buyerPage.getByText("@e2e_live_tg_999")).toHaveCount(0);

      // 双盲评价阶段 1：买方先评 -> 卖方看不到买方评价正文
      await buyerPage
        .getByPlaceholder(/请客观填写交易体验/)
        .fill("E2E_BUYER_BLIND_REVIEW_TEXT_77");
      await buyerPage.getByRole("button", { name: "提交评价" }).click();
      await expect(buyerPage.getByText("E2E_BUYER_BLIND_REVIEW_TEXT_77")).toBeVisible({ timeout: 10_000 });

      await page.reload();
      await expect(page.getByText(/对方已提交评价（当前处于双盲保密中/)).toBeVisible();
      await expect(page.getByText("E2E_BUYER_BLIND_REVIEW_TEXT_77")).toHaveCount(0);

      // 双盲评价阶段 2：卖方后评 -> 双双同步公开！
      await page.getByPlaceholder(/请客观填写交易体验/).fill("E2E_SELLER_REVIEW_OK_88");
      await page.getByRole("button", { name: "提交评价" }).click();
      await expect(page.getByText("E2E_BUYER_BLIND_REVIEW_TEXT_77")).toBeVisible({ timeout: 10_000 });

      // 访问公开商家主页 /merchants/[slug] 验证独立商家信誉展示及免责声明
      await buyerPage.goto(`${server.baseUrl}/merchants/${encodeURIComponent(merchantSlug)}`);
      await expect(buyerPage.getByText("商家信誉与交易评价概览")).toBeVisible();
      await expect(buyerPage.getByText("加权好评率 100.00%")).toBeVisible();
      await expect(buyerPage.getByText("E2E_BUYER_BLIND_REVIEW_TEXT_77")).toBeVisible();
      await expect(buyerPage.getByText(/不代表 HelloPit 对商品、服务、付款或实际履约作出核验或担保/)).toBeVisible();
    } finally {
      await buyerCtx.close();
    }
  });

  test("4. 邮件通知偏好中心保存与免登录 /email/unsubscribe GET 只读 + 点击确认退订闭环", async ({
    page,
    browser,
  }) => {
    await page.goto(`${server.baseUrl}/login`);
    await page.fill("#login-email", buyerUser.email);
    await page.fill("#login-password", "Password!234");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`);

    await page.goto(`${server.baseUrl}/settings/notifications/email`);
    const communityBox = page.getByRole("switch").first();
    await expect(communityBox).toBeChecked();
    await communityBox.uncheck();
    await expect(page.getByText(/邮件通知偏好已保存/)).toBeVisible({ timeout: 10_000 });

    // 为 buyerUser 签发 trade_updates 退订 Token，并在全新匿名浏览器窗口访问 /email/unsubscribe
    const issued = await issueUnsubscribeToken(db, {
      accountId: buyerUser.accountId,
      category: "trade_updates",
    });

    const anonCtx = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    try {
      await anonPage.goto(
        `${server.baseUrl}/email/unsubscribe?token=${encodeURIComponent(issued.rawToken)}`
      );
      // GET 渲染严格只读：确认按钮仍存在且尚未退订
      const confirmBtn = anonPage.getByRole("button", { name: "确认退订此类邮件" });
      await expect(confirmBtn).toBeVisible();
      await anonPage.reload();
      await expect(confirmBtn).toBeVisible();

      // 点击确认退订并刷新确认持久化
      await confirmBtn.click();
      await expect(anonPage.getByText("已完成退订生效")).toBeVisible({ timeout: 10_000 });
    } finally {
      await anonCtx.close();
    }
  });

  test("5. 移动端响应式视口（390x844）商家公开页、交易工作台与偏好中心无横向溢出", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${server.baseUrl}/login`);
    await page.fill("#login-email", buyerUser.email);
    await page.fill("#login-password", "Password!234");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`);

    for (const url of [
      `${server.baseUrl}/merchants/${encodeURIComponent(merchantSlug)}`,
      transactionUrl,
      `${server.baseUrl}/settings/notifications/email`,
    ]) {
      await page.goto(url);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow, `Mobile viewport overflow on ${url}`).toBe(false);
    }
  });
});
