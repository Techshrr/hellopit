import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedTaxonomy } from "@/modules/taxonomy";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { generateOpaqueToken, hashSecretToken } from "@/shared/security";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

describe("T04 真实 Next.js HTTP 邮箱验证门禁与未验证匿名降级集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t04_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t04-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t04-%'");
    const keys = [
      ...(await redis.keys("*10.41.*")),
      ...(await redis.keys("*http_t04_*")),
      ...(await redis.keys("cooldown:auth:resend-verify:*")),
      ...(await redis.keys("rl:auth:resend-verify:*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t04-tech", name: "T04技术", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t04-tech",
          slug: "http-t04-node",
          name: "T04节点",
          sortOrder: 1,
        },
      ],
    });

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("未验证账户应降级匿名浏览公开页、被禁止访问私有中心/接口返回 403，且 GET 验证链接防预抓取仅 POST 激活", async () => {
    // 1. 注册未验证账户
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.41.0.1",
      },
      body: JSON.stringify({
        email: "http_t04_u1@example.com",
        username: "http_t04_u1",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));

    // 2. 未验证状态访问公开首页 / 与 /n/<slug>：必须 200 返回匿名访客视图，不泄露用户名与私有信息
    const homeRes = await fetch(`${server.baseUrl}/`, {
      headers: { Cookie: cookie },
    });
    expect(homeRes.status).toBe(200);
    const homeHtml = await homeRes.text();
    expect(homeHtml).toContain("HelloPit");
    expect(homeHtml).toContain("登录");
    expect(homeHtml).toContain("注册");
    expect(homeHtml).not.toContain("http_t04_u1");

    const nodeRes = await fetch(`${server.baseUrl}/n/http-t04-node`, {
      headers: { Cookie: cookie },
    });
    expect(nodeRes.status).toBe(200);
    const nodeHtml = await nodeRes.text();
    expect(nodeHtml).toContain("T04节点");
    expect(nodeHtml).not.toContain("http_t04_u1");

    // 3. 未验证状态访问 /settings 个人账户中心被重定向到 /verify-email
    const settingsRes = await fetch(`${server.baseUrl}/settings`, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });
    expect([303, 307, 308]).toContain(settingsRes.status);
    expect(settingsRes.headers.get("location")).toContain("/verify-email");

    // 4. 未验证状态调用 Member 私有接口返回 403 EMAIL_NOT_VERIFIED（且禁止缓存）
    for (const apiPath of ["/api/v1/auth/me", "/api/v1/auth/sessions"]) {
      const apiRes = await fetch(`${server.baseUrl}${apiPath}`, {
        headers: { Cookie: cookie },
      });
      expect(apiRes.status).toBe(403);
      expect(apiRes.headers.get("cache-control")).toContain("no-store");
      const errBody = (await apiRes.json()) as { error: { code: string } };
      expect(errBody.error.code).toBe("EMAIL_NOT_VERIFIED");
    }

    // 未验证状态允许检查验证状态并重发验证邮件（带冷却）
    const statusRes = await fetch(`${server.baseUrl}/api/v1/auth/verification-status`, {
      headers: { Cookie: cookie },
    });
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({
      verified: false,
      pendingVerification: true,
    });

    const resendRes = await fetch(`${server.baseUrl}/api/v1/auth/verify-email/resend`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.41.0.2",
        Cookie: cookie,
      },
      body: "{}",
    });
    expect(resendRes.status).toBe(200);

    const cooldownRes = await fetch(`${server.baseUrl}/api/v1/auth/verify-email/resend`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.41.0.2",
        Cookie: cookie,
      },
      body: "{}",
    });
    expect(cooldownRes.status).toBe(429);

    // 5. 注入一个待验证令牌测试防邮件网关预抓取：GET /verify-email?token=... 与 GET /api/v1/auth/verify-email?token=... 均不得消耗令牌
    const acctRes = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE username_lower = 'http_t04_u1'"
    );
    const accountId = acctRes.rows[0]!.id;
    const rawVerifyToken = generateOpaqueToken(32);
    await pool.query(
      `INSERT INTO auth_tokens (account_id, purpose, token_hash, target_email, expires_at)
       VALUES ($1, 'email_verification', $2, 'http_t04_u1@example.com', NOW() + INTERVAL '30 minutes')`,
      [accountId, hashSecretToken(rawVerifyToken)]
    );

    const getVerifyPage = await fetch(
      `${server.baseUrl}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`,
      { headers: { Cookie: cookie } }
    );
    expect(getVerifyPage.status).toBe(200);
    const verifyHtml = await getVerifyPage.text();
    expect(verifyHtml).toContain("确认激活邮箱");

    const getApiVerify = await fetch(
      `${server.baseUrl}/api/v1/auth/verify-email?token=${encodeURIComponent(rawVerifyToken)}`
    );
    expect(getApiVerify.status).toBe(405);

    // 预抓取结束后，账户仍为未验证
    const stillUnverified = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: cookie },
    });
    expect(stillUnverified.status).toBe(403);

    // 6. 通过 POST /api/v1/auth/verify-email 正式激活为 TL0 Member
    const postVerify = await fetch(`${server.baseUrl}/api/v1/auth/verify-email`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ token: rawVerifyToken }),
    });
    expect(postVerify.status).toBe(200);
    const verifiedPayload = (await postVerify.json()) as {
      ok: boolean;
      user: { emailVerified: boolean; trustLevel: number };
    };
    expect(verifiedPayload.ok).toBe(true);
    expect(verifiedPayload.user.emailVerified).toBe(true);
    expect(verifiedPayload.user.trustLevel).toBe(0);

    // 激活后访问 /settings 与 /api/v1/auth/me、/api/v1/auth/sessions 全部正常放行
    const settingsAfter = await fetch(`${server.baseUrl}/settings`, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });
    expect(settingsAfter.status).toBe(200);
    expect(await settingsAfter.text()).toContain("http_t04_u1");

    const meAfter = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: cookie },
    });
    expect(meAfter.status).toBe(200);
    const meJson = (await meAfter.json()) as { user: { trustLevel: number; emailVerified: boolean } };
    expect(meJson.user.trustLevel).toBe(0);
    expect(meJson.user.emailVerified).toBe(true);
  });

  it("未验证账户在验证页面应可正常执行退出登录", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.41.0.9",
      },
      body: JSON.stringify({
        email: "http_t04_logout@example.com",
        username: "http_t04_logout",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));

    const logoutRes = await fetch(`${server.baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: "{}",
    });
    expect(logoutRes.status).toBe(200);

    const statusAfter = await fetch(`${server.baseUrl}/api/v1/auth/verification-status`, {
      headers: { Cookie: cookie },
    });
    expect(statusAfter.status).toBe(401);
  });
});
