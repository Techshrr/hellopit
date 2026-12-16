import http from "node:http";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { ensureEmailDispatchRegistered } from "@/app/_lib/email-dispatch-bootstrap";
import { createTopic } from "@/modules/discussion";
import { bootstrapEmailDomainAllowlist, registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { ensureLegalCatalogSeeded } from "@/modules/legal";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();
ensureEmailDispatchRegistered();

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing");
  return decodeURIComponent(m[1]);
}

test.describe("UI/UX 全站整改专项 Playwright E2E 验收", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  const capturedMails: Array<{ to: string; subject: string; text: string }> = [];
  let mailSinkServer: http.Server;
  let mailSinkUrl = "";
  let server: RunningNextServer;

  let adminUser!: { accountId: number; publicId: string; username: string; email: string };
  let memberUser!: { accountId: number; publicId: string; username: string; email: string };
  let codeTopicPublicId = "";

  async function cleanup() {
    await pool.query("DELETE FROM moderation_logs WHERE target_type = 'config' AND target_public_id = 'site.branding'");
    await pool.query("DELETE FROM system_configs WHERE key LIKE 'site.branding%'");
    await pool.query("DELETE FROM legal_acceptances WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'e2e_uirem_%')");
    await pool.query("DELETE FROM outbox_events WHERE payload->>'topicPublicId' IN (SELECT public_id FROM topics WHERE title LIKE '[UI-E2E]%')");
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'e2e-uirem-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[UI-E2E]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'e2e_uirem_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'e2e-uirem-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'e2e-uirem-%'");
    const keys = [
      ...(await redis.keys("*10.230.*")),
      ...(await redis.keys("*e2e_uirem_*")),
      ...(await redis.keys("*auth:regcode:*e2e_uirem_*")),
      ...(await redis.keys("*auth:login:*")),
      "site:branding:meta:v1",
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
        remoteIp: "10.230.0.1",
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

  test.beforeAll(async () => {
    test.setTimeout(90_000);
    await runMigrationsWithLock(pool);
    await cleanup();
    await ensureLegalCatalogSeeded(db);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "e2e-ui-remediation",
        reason: "Allow example.com for UI remediation E2E",
        source: "test_setup",
      }
    ).catch(() => undefined);

    await seedTaxonomy(db, {
      tabs: [{ slug: "e2e-uirem-tab", name: "E2E技术区", sortOrder: 20 }],
      nodes: [
        {
          tabSlug: "e2e-uirem-tab",
          slug: "e2e-uirem-dev",
          name: "E2E代码节点",
          description: "代码高亮与回复引用测试",
          isTradeEnabled: false,
          sortOrder: 1,
        },
      ],
    });

    adminUser = await createVerifiedUser("e2e_uirem_adm", "admin", 4);
    memberUser = await createVerifiedUser("e2e_uirem_mem", "member", 1);

    const createdTopic = await createTopic(
      { db, redis },
      {
        authorAccountId: memberUser.accountId,
        authorTrustLevel: 1,
        nodeSlug: "e2e-uirem-dev",
        title: "[UI-E2E] 代码块高亮与自然回复交互验证",
        bodyMarkdown: [
          "下面是一段 TypeScript 示例：",
          "",
          "```ts",
          "const answer: number = 42;",
          "export function greet(name: string) {",
          "  return `hello ${name}`;",
          "}",
          "```",
        ].join("\n"),
      }
    );
    codeTopicPublicId = createdTopic.publicId;

    mailSinkServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
            to: string;
            subject: string;
            text: string;
          };
          capturedMails.push(parsed);
        } catch {
          // ignore
        }
        res.statusCode = 202;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ id: `e2e-sink-${capturedMails.length}` }));
      });
    });

    await new Promise<void>((resolve) => {
      mailSinkServer.listen(0, "127.0.0.1", () => {
        const addr = mailSinkServer.address();
        if (addr && typeof addr !== "string") {
          mailSinkUrl = `http://127.0.0.1:${addr.port}/send`;
        }
        resolve();
      });
    });

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        MAIL_TRANSPORT: "http",
        MAIL_HTTP_ENDPOINT: mailSinkUrl,
        MAIL_FROM: "noreply@example.com",
      },
    });
  });

  test.afterAll(async () => {
    await server?.stop();
    await new Promise<void>((resolve) => mailSinkServer.close(() => resolve()));
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  test("1. /login 无管理员用户名提示，/admin 匿名重定向至 /admin/login 且登录后展示独立 AdminShell", async ({
    page,
  }) => {
    await page.goto(`${server.baseUrl}/login`);
    await expect(page.locator("#login-email")).toHaveAttribute("type", "email");
    await expect(page.locator("body")).not.toContainText("管理员用户名");

    await page.goto(`${server.baseUrl}/reset-password`);
    await expect(page.getByRole("heading", { name: "找回或重置密码" })).toBeVisible();

    await page.goto(`${server.baseUrl}/admin`);
    await expect(page).toHaveURL(`${server.baseUrl}/admin/login`);
    await expect(page.getByRole("heading", { name: "管理员后台登录" })).toBeVisible();

    await page.fill("#admin-login-identifier", adminUser.username);
    await page.fill("#admin-login-password", "Password!234");
    await page.getByRole("button", { name: "登录管理后台" }).click();
    await expect(page).toHaveURL(/\/admin(\?|$)/, { timeout: 15_000 });

    await expect(page.getByRole("heading", { name: "运营概览 — HelloPit 管理后台" })).toBeVisible();
    await expect(page.getByRole("link", { name: "返回前台社区" })).toBeVisible();
    await expect(page.getByText("启用邮箱白名单域名")).toBeVisible();
    await expect(page.getByText("暂无热门帖子")).toHaveCount(0);

    await page.getByRole("link", { name: "会员管理" }).first().click();
    await expect(page).toHaveURL(/\/admin\?section=users/);
    await expect(page.getByRole("heading", { name: "会员管理 — HelloPit 管理后台" })).toBeVisible();

    await page.getByRole("link", { name: "法律与合规" }).first().click();
    await expect(page).toHaveURL(/\/admin\?section=compliance/);
    await expect(page.getByRole("heading", { name: "法律与合规 — HelloPit 管理后台" })).toBeVisible();

    await page.goto(`${server.baseUrl}/admin/updates`);
    await expect(page.getByRole("heading", { name: "HelloPit 在线更新与维护中心" })).toBeVisible();
    await expect(page.getByRole("link", { name: "← 返回运营概览" })).toBeVisible();
  });

  test("2. /register 验证码、确认密码与单勾选协议拦截（含打开条款不丢输入）及完整激活闭环", async ({ page }) => {
    const testEmail = "e2e_uirem_reg1@example.com";
    const testUsername = "e2e_uirem_reg1";

    await page.goto(`${server.baseUrl}/register`);
    const legalCheckbox = page.locator("#reg-accept-legal");
    await expect(legalCheckbox).not.toBeChecked();

    await page.fill("#reg-email", testEmail);
    await page.getByRole("button", { name: "发送验证码" }).click();
    await expect(page.getByText(/验证码已发送至邮箱/)).toBeVisible({ timeout: 10_000 });

    const sentMail = capturedMails.find((m) => m.to === testEmail);
    expect(sentMail).toBeDefined();
    const regCode = sentMail?.text.match(/(\d{6})/)?.[1];
    expect(regCode).toBeTruthy();

    await page.fill("#reg-email-code", regCode!);
    await page.fill("#reg-username", testUsername);
    await page.fill("#reg-password", "Password!234");
    await page.fill("#reg-password-confirm", "Mismatch!234");
    await page.getByRole("button", { name: "提交注册" }).click();
    await expect(page.getByText("两次输入的密码不一致，请核对后重试")).toBeVisible();

    await page.fill("#reg-password-confirm", "Password!234");
    await page.getByRole("button", { name: "提交注册" }).click();
    await expect(
      page.getByText("请先阅读并勾选同意《服务条款》《可接受使用政策》《隐私政策》与《Cookie 政策》").first()
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "《可接受使用政策》" })).toBeVisible();
    await expect(page.getByRole("link", { name: "《Cookie 政策》" })).toBeVisible();

    // 点击协议链接打开新标签，不应误勾选也不应清空表单已填输入
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("link", { name: "《服务条款》" }).click(),
    ]);
    await popup.close();
    await expect(page.locator("#reg-username")).toHaveValue(testUsername);
    await expect(legalCheckbox).not.toBeChecked();

    await legalCheckbox.check();
    await page.getByRole("button", { name: "提交注册" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`, { timeout: 15_000 });
  });

  test("3. 代码块语法高亮+复制工具栏，以及无弹窗自然回复此楼引用交互", async ({ page }) => {
    let dialogTriggered = false;
    page.on("dialog", async (dialog) => {
      dialogTriggered = true;
      await dialog.dismiss();
    });

    await page.goto(`${server.baseUrl}/login`);
    await page.fill("#login-email", memberUser.email);
    await page.fill("#login-password", "Password!234");
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(`${server.baseUrl}/`);

    await page.goto(`${server.baseUrl}/t/${encodeURIComponent(codeTopicPublicId)}`);
    await expect(page.locator("pre.hp-code .hljs-keyword").first()).toBeVisible();
    await expect(page.locator(".hp-code-toolbar")).toContainText("TypeScript");
    await expect(page.getByRole("button", { name: "复制代码" })).toBeVisible();

    // 先发表 #1 楼
    await page.fill("#reply-markdown", "首条技术评论：请看上面的类型声明。");
    await page.getByRole("button", { name: "发送回复" }).click();
    await expect(page.locator("#reply-1")).toBeVisible({ timeout: 10_000 });

    // 点击「回复此楼」自然插入引用前缀并发布 #2 楼
    await page.locator("#reply-1").getByRole("button", { name: "回复此楼" }).click();
    await expect(page.locator("#reply-markdown")).toHaveValue(
      new RegExp(`^#1 @${memberUser.username} `)
    );
    await page.locator("#reply-markdown").fill(`#1 @${memberUser.username} 同意，类型非常清楚。`);
    await page.getByRole("button", { name: "发送回复" }).click();
    await expect(page.locator("#reply-2")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("#reply-2 [data-floor-ref='1']")).toBeVisible();
    expect(dialogTriggered).toBe(false);
  });

  test("4. 管理后台九分组切换与网站基本设置及品牌资产动态上传、全站即时生效及恢复默认闭环", async ({ page }) => {
    await page.goto(`${server.baseUrl}/admin/login`);
    await page.fill("#admin-login-identifier", adminUser.username);
    await page.fill("#admin-login-password", "Password!234");
    await page.getByRole("button", { name: "登录管理后台" }).click();
    await expect(page).toHaveURL(/\/admin(\?|$)/, { timeout: 15_000 });

    await page.goto(`${server.baseUrl}/admin?section=settings`);
    await expect(page.getByRole("heading", { name: "网站基本信息与 SEO 设置" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "网站品牌资产与标识设置" })).toBeVisible();

    await page.fill("#site-setting-copyright", "© 2026 CustomBrandTest");
    await page.getByRole("button", { name: "保存网站设置" }).click();
    await expect(page.getByText("网站基本信息与 SEO 配置已保存并刷新全站缓存。").first()).toBeVisible({
      timeout: 10_000,
    });

    const logoPng = await sharp({
      create: { width: 180, height: 48, channels: 4, background: { r: 59, g: 91, b: 219, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const lightSlot = page.getByTestId("brand-slot-logo_light");
    await lightSlot.getByTestId("brand-file-logo_light").setInputFiles({
      name: "custom-light-logo.png",
      mimeType: "image/png",
      buffer: logoPng,
    });
    await lightSlot.getByRole("button", { name: "上传并生效" }).click();
    await expect(lightSlot.getByTestId("brand-preview-logo_light")).toBeVisible({ timeout: 10_000 });

    await page.goto(`${server.baseUrl}/`);
    await expect(page.getByText("© 2026 CustomBrandTest")).toBeVisible();
    const customLogo = page.getByTestId("site-brand-logo-light").first();
    await expect(customLogo).toBeVisible();
    await expect(customLogo).toHaveAttribute("src", /\/api\/v1\/branding\/assets\/logo_light\?v=/);

    await page.goto(`${server.baseUrl}/admin?section=settings`);
    await page.getByTestId("brand-slot-logo_light").getByRole("button", { name: "恢复默认" }).click();
    await page.getByRole("button", { name: "确认恢复默认" }).click();
    await expect(page.getByTestId("brand-slot-logo_light").getByText("默认标识")).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole("button", { name: "恢复默认信息" }).click();
    await page.getByRole("button", { name: "确认恢复默认" }).click();
    await expect(page.getByText("网站基本信息与 SEO 已恢复为系统默认设置。").first()).toBeVisible({
      timeout: 10_000,
    });

    await page.goto(`${server.baseUrl}/`);
    await expect(page.getByTestId("site-brand-default").first()).toBeVisible();
    await expect(page.getByText("© 2026 HelloPit")).toBeVisible();
  });
});
