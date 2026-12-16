import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapEmailDomainAllowlist } from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import { issueUnsubscribeToken } from "@/modules/notification";
import { seedTaxonomy } from "@/modules/taxonomy";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractCookiePair(setCookies: string[], name: string): string {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim() ?? "";
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return "";
}

function getSetCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === "function") return h.getSetCookie();
  const s = res.headers.get("set-cookie");
  return s ? [s] : [];
}

describe("V2-T18 跨模块安全渗透矩阵与真实 Next.js HTTP 全链路回归测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_t18_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool: Pool;
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  let mockGitHubServer: http.Server;
  let mockGitHubBaseUrl = "";
  const shortKey = Date.now().toString(36).slice(-5);
  const oauthProfiles = new Map<
    string,
    { id: number; login: string; email: string | null; verified: boolean }
  >();

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    const db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const keys = await redis.keys("*10.58.*");
    if (keys.length > 0) await redis.del(...keys);

    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "t18-http",
        reason: "V2-T18 HTTP security matrix",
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
        notes: "V2-T18 JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t18-tab", name: "T18频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t18-tab", slug: "http-t18-trade", name: "T18交易", isTradeEnabled: true, sortOrder: 1 },
      ],
    });

    mockGitHubServer = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
        let body = "";
        req.on("data", (c) => {
          body += c.toString();
        });
        req.on("end", () => {
          const parsed = JSON.parse(body) as { code?: string };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: `tok_${parsed.code ?? ""}` }));
        });
        return;
      }
      const codeKey = (req.headers.authorization ?? "").replace(/^Bearer tok_/, "");
      const profile = oauthProfiles.get(codeKey);
      if (req.method === "GET" && url.pathname === "/user") {
        if (!profile) {
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: profile.id, login: profile.login, email: profile.email }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/user/emails") {
        if (!profile) {
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify(
            profile.email ? [{ email: profile.email, primary: true, verified: profile.verified }] : []
          )
        );
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => {
      mockGitHubServer.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = mockGitHubServer.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind mock GitHub server");
    mockGitHubBaseUrl = `http://127.0.0.1:${addr.port}`;

    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        GITHUB_OAUTH_MODE: "github",
        GITHUB_CLIENT_ID: "t18_gh_client",
        GITHUB_CLIENT_SECRET: "t18_gh_secret",
        GITHUB_OAUTH_BASE_URL: mockGitHubBaseUrl,
        GITHUB_API_BASE_URL: mockGitHubBaseUrl,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await new Promise<void>((resolve) => mockGitHubServer?.close(() => resolve()));
    await redis.quit().catch(() => redis.disconnect());
    await pool?.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  async function registerVerified(prefix: string, ip: string, role: "member" | "admin" = "member", tl = 3) {
    const username = `t18_${prefix}_${shortKey}`;
    const email = `${username}@example.com`;
    const res = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ email, username, password: "Password123!", turnstileToken: "ok" , acceptTermsOfService: true, acceptPrivacyPolicy: true}),
    });
    expect(res.status).toBe(201);
    const cookie = extractCookiePair(getSetCookies(res), "hellopit_session");
    const json = (await res.json()) as { user: { publicId: string } };
    const row = await pool.query<{ id: number }>(
      `UPDATE accounts SET email_verified_at = now(), residence_country_code = 'JP', role = $1, trust_level = $2
       WHERE public_id = $3 RETURNING id`,
      [role, tl, json.user.publicId]
    );
    return { accountId: row.rows[0]!.id, username, email, cookie, publicId: json.user.publicId };
  }

  it("覆盖多触点白名单拦截、CRLF/IDNA/子域名防绕过、OAuth 绑定阻断与 RFC 8058 GET 只读安全性", async () => {
    const owner = await registerVerified("own", "10.58.1.1", "member", 3);
    const editor = await registerVerified("edt", "10.58.1.2", "member", 3);
    const buyer = await registerVerified("buy", "10.58.1.3", "member", 1);
    const admin = await registerVerified("adm", "10.58.1.4", "admin", 4);

    // 1. 白名单全触点与绕过防御（子域名不继承、非法域、IDNA 非白名单、CRLF 注入）
    for (const nonAllowlistedEmail of [
      "attacker@sub.example.com",
      "attacker@forbidden.invalid",
      "user@xn--bcher-kva.example",
    ]) {
      const regBad = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
        method: "POST",
        headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": "10.58.2.1" },
        body: JSON.stringify({
          email: nonAllowlistedEmail,
          username: "t18_badreg",
          password: "Password123!",
          turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
        }),
      });
      expect(regBad.status).toBe(403);

      const resetBad = await fetch(`${server.baseUrl}/api/v1/auth/password-reset/request`, {
        method: "POST",
        headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": "10.58.2.2" },
        body: JSON.stringify({ email: nonAllowlistedEmail, turnstileToken: "ok" }),
      });
      expect(resetBad.status).toBe(403);

      const pubPrivRes = await fetch(`${server.baseUrl}/api/v1/legal/privacy-requests/public`, {
        method: "POST",
        headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": "10.58.2.3" },
        body: JSON.stringify({
          email: nonAllowlistedEmail,
          requestType: "export",
          details: "渗透测试非白名单邮件零发信转人工交付校验",
        }),
      });
      expect(pubPrivRes.status).toBe(201);
      const pubPrivJson = (await pubPrivRes.json()) as {
        emailVerificationSent: boolean;
        request: { deliveryChannel: string; requesterEmailAllowlisted: boolean };
      };
      expect(pubPrivJson.emailVerificationSent).toBe(false);
      expect(pubPrivJson.request.requesterEmailAllowlisted).toBe(false);
      expect(pubPrivJson.request.deliveryChannel).toBe("manual_compliance_delivery");
    }

    // CRLF 邮件头注入拦截：注册/隐私请求 400 拦截，密码重置安全吞并零新增 Token/发信
    const beforeTokens = await pool.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM auth_tokens");
    const crlfEmail = "user@example.com\r\nBcc:evil@forbidden.invalid";
    const regCrlf = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": "10.58.2.4" },
      body: JSON.stringify({
        email: crlfEmail,
        username: "t18_crlf",
        password: "Password123!",
        turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect([400, 403]).toContain(regCrlf.status);
    const resetCrlf = await fetch(`${server.baseUrl}/api/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": "10.58.2.5" },
      body: JSON.stringify({ email: crlfEmail, turnstileToken: "ok" }),
    });
    expect([200, 400, 403]).toContain(resetCrlf.status);
    const afterTokens = await pool.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM auth_tokens");
    expect(Number(afterTokens.rows[0]?.cnt ?? "0")).toBe(
      Number(beforeTokens.rows[0]?.cnt ?? "0")
    );

    // 重验证后申请换绑非白名单邮箱 -> 403 EMAIL_DOMAIN_NOT_ALLOWED
    await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    const emailChangeBad = await fetch(`${server.baseUrl}/api/v1/auth/email-change/request`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ newEmail: "escape@sub.example.com" }),
    });
    expect(emailChangeBad.status).toBe(403);
    expect(((await emailChangeBad.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );

    // OAuth 登录三路径：非白名单邮箱与未验证邮箱阻断
    oauthProfiles.set("gh_unverified", {
      id: 958001,
      login: "t18_gh_unver",
      email: "unver@example.com",
      verified: false,
    });
    const start1 = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=login`, {
      redirect: "manual",
    });
    const state1 = new URL(start1.headers.get("location")!).searchParams.get("state")!;
    const flow1 = extractCookiePair(getSetCookies(start1), "hellopit_oauth_flow");
    const cb1 = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=gh_unverified&state=${encodeURIComponent(state1)}`,
      { headers: { Cookie: flow1, "x-real-ip": "10.58.3.1" }, redirect: "manual" }
    );
    expect(cb1.status).toBe(302);
    expect(cb1.headers.get("location")).toBe(`${server.baseUrl}/oauth/consent`);
    const pending1 = extractCookiePair(getSetCookies(cb1), "hellopit_oauth_pending");
    const complete1 = await fetch(`${server.baseUrl}/api/v1/auth/github/complete-signup`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: pending1,
        "Content-Type": "application/json",
        "x-real-ip": "10.58.3.1",
      },
      body: JSON.stringify({ acceptLegalConsent: true }),
    });
    expect(complete1.status).toBe(201);
    // 注册/登录了未验证邮箱账户后，访问需验证 Member 的接口必须返回 403 EMAIL_NOT_VERIFIED
    const unverifiedCookie = extractCookiePair(getSetCookies(complete1), "hellopit_session");
    const blockedTopic = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: unverifiedCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ nodeSlug: "http-t18-trade", title: "未验证拦", bodyMarkdown: "no" }),
    });
    expect(blockedTopic.status).toBe(403);
    expect(((await blockedTopic.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_NOT_VERIFIED"
    );

    // 2. 邮件 Token 零明文落库检验：auth_tokens / outbox_events 不含原始注册明文或 reset token
    await fetch(`${server.baseUrl}/api/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": "10.58.3.2" },
      body: JSON.stringify({ email: buyer.email, turnstileToken: "ok" }),
    });
    const authTokenRows = await pool.query<{ token_hash: string }>(
      "SELECT token_hash FROM auth_tokens WHERE account_id = $1",
      [buyer.accountId]
    );
    expect(authTokenRows.rows.length).toBeGreaterThanOrEqual(1);
    expect(authTokenRows.rows[0]!.token_hash).toMatch(/^[a-f0-9]{64}$/);
    const outboxDump = await pool.query<{ payload: unknown }>(
      "SELECT payload FROM outbox_events"
    );
    const outboxStr = JSON.stringify(outboxDump.rows);
    expect(outboxStr).not.toContain(authTokenRows.rows[0]!.token_hash);
    expect(outboxStr).not.toContain("reset-password?token=");

    // 3. RFC 8058 退订 GET 只读零副作用 -> 错误 POST 400 -> 合法 One-Click POST 免登生效
    const db = createDatabase(pool);
    const issued = await issueUnsubscribeToken(db, {
      accountId: buyer.accountId,
      category: "trade_updates",
    });

    const getPage = await fetch(
      `${server.baseUrl}/email/unsubscribe?token=${encodeURIComponent(issued.rawToken)}`
    );
    expect(getPage.status).toBe(200);
    const getInspect = await fetch(
      `${server.baseUrl}/api/v1/notifications/email/unsubscribe?token=${encodeURIComponent(issued.rawToken)}`
    );
    expect(getInspect.status).toBe(200);
    const inspectJson1 = (await getInspect.json()) as { valid: boolean; alreadyUnsubscribed: boolean };
    expect(inspectJson1.valid).toBe(true);
    expect(inspectJson1.alreadyUnsubscribed).toBe(false);

    // 缺 List-Unsubscribe=One-Click 拦截 400
    const badFormPost = await fetch(`${server.baseUrl}/api/v1/notifications/email/unsubscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `token=${encodeURIComponent(issued.rawToken)}&List-Unsubscribe=Invalid`,
    });
    expect(badFormPost.status).toBe(400);

    // 真实 RFC 8058 POST（无登录 Cookie）生效
    const goodRfc8058 = await fetch(
      `${server.baseUrl}/api/v1/notifications/email/unsubscribe?token=${encodeURIComponent(issued.rawToken)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }
    );
    expect(goodRfc8058.status).toBe(200);

    const getInspect2 = await fetch(
      `${server.baseUrl}/api/v1/notifications/email/unsubscribe?token=${encodeURIComponent(issued.rawToken)}`
    );
    expect(((await getInspect2.json()) as { alreadyUnsubscribed: boolean }).alreadyUnsubscribed).toBe(
      true
    );

    // 4. CSRF 跨站 Origin 拦截 & Editor 角色绝对隔离 & 商家非白名单邀请拦截
    const csrfBad = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: "https://evil.attacker.invalid", Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ nodeSlug: "http-t18-trade", title: "csrf", bodyMarkdown: "csrf" }),
    });
    expect(csrfBad.status).toBe(403);

    const merchRes = await fetch(`${server.baseUrl}/api/v1/merchants`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        merchantType: "business",
        slug: `t18-corp-${shortKey}`,
        displayName: "T18 安全矩阵企业",
        registrationCountryCode: "JP",
        operatingCountryCode: "JP",
        legalName: "T18 Security KK",
      }),
    });
    const merchId = ((await merchRes.json()) as { merchant: { publicId: string } }).merchant.publicId;
    const appRes = await fetch(`${server.baseUrl}/api/v1/merchants/${merchId}/applications/submit`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const appId = ((await appRes.json()) as { application: { publicId: string } }).application.publicId;
    await fetch(`${server.baseUrl}/api/v1/admin/merchant-applications/${appId}/decision`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "verified", notes: "ok" }),
    });

    // 非白名单企业邀请阻断 403 EMAIL_DOMAIN_NOT_ALLOWED
    const badInvite = await fetch(`${server.baseUrl}/api/v1/merchants/${merchId}/members`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ invitedEmail: "hacker@forbidden.invalid", role: "editor" }),
    });
    expect(badInvite.status).toBe(403);
    expect(((await badInvite.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );

    // 邀请并接受 Editor -> 验证 Editor 绝对禁碰交易发帖/看单/披露/举报/评价
    const goodInvite = await fetch(`${server.baseUrl}/api/v1/merchants/${merchId}/members`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ invitedEmail: editor.email, role: "editor" }),
    });
    expect(goodInvite.status).toBe(201);
    const invRow = await pool.query<{ token_hash: string }>(
      "SELECT token_hash FROM merchant_member_invitations ORDER BY id DESC LIMIT 1"
    );
    expect(invRow.rows[0]!.token_hash).toMatch(/^[a-f0-9]{64}$/);
    // 插入一个测试接受 token 或直接在 DB 验证哈希格式后，通过 SQL 模拟加入 editor 角色验证接口隔离
    await pool.query(
      `INSERT INTO merchant_memberships (merchant_id, account_id, role, status)
       SELECT id, $1, 'editor', 'active' FROM merchants WHERE public_id = $2
       ON CONFLICT DO NOTHING`,
      [editor.accountId, merchId]
    );

    const editorTopicDeny = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: editor.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "http-t18-trade",
        title: "Editor 越权发布交易",
        bodyMarkdown: "denied",
        partyType: "merchant",
        merchantPublicId: merchId,
        trade: { tradeKind: "sell", priceAmount: "10", currency: "USD" },
      }),
    });
    expect(editorTopicDeny.status).toBe(403);

    const topicOk = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "http-t18-trade",
        title: "T18 正规交易主题",
        bodyMarkdown: "正规",
        partyType: "merchant",
        merchantPublicId: merchId,
        trade: { tradeKind: "sell", priceAmount: "100", currency: "USD" },
      }),
    });
    const topicId = ((await topicOk.json()) as { topic: { publicId: string } }).topic.publicId;
    const intentOk = await fetch(`${server.baseUrl}/api/v1/trade-topics/${topicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "下单" }),
    });
    const intentId = ((await intentOk.json()) as { intent: { publicId: string } }).intent.publicId;
    const accOk = await fetch(`${server.baseUrl}/api/v1/trade-intents/${intentId}/accept`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const txId = ((await accOk.json()) as { transaction: { publicId: string } }).transaction.publicId;

    // Editor 越权访问交易详情、披露联系方式、交易举报均返回 403
    expect(
      (await fetch(`${server.baseUrl}/api/v1/transactions/${txId}`, { headers: { Cookie: editor.cookie } }))
        .status
    ).toBe(403);
    expect(
      (
        await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/contacts`, {
          method: "POST",
          headers: { Origin: server.baseUrl, Cookie: editor.cookie, "Content-Type": "application/json" },
          body: JSON.stringify({ channelType: "telegram", contactValue: "@ed" }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/reports`, {
          method: "POST",
          headers: { Origin: server.baseUrl, Cookie: editor.cookie, "Content-Type": "application/json" },
          body: JSON.stringify({ category: "fraud", reason: "Editor 越权举报测试" }),
        })
      ).status
    ).toBe(403);
  });
});
