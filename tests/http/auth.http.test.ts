import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

describe("T03 真实 Next.js HTTP 认证 Cookie、CSRF 与防缓存集成测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t03_%'");
    const keys = [
      ...(await redis.keys("*10.10.*")),
      ...(await redis.keys("*http_t03_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t03_%'");
    const keys = [
      ...(await redis.keys("*10.10.*")),
      ...(await redis.keys("*http_t03_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("真实 HTTP 注册、Cookie 属性、会话查询、吊销立即 401 与登出闭环", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.10.0.1",
      },
      body: JSON.stringify({
        email: "http_t03_u1@example.com",
        username: "http_t03_u1",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });

    expect(regRes.status).toBe(201);
    expect(regRes.headers.get("cache-control")).toContain("no-store");
    const setCookie = regRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");

    const cookiePair1 = extractSessionCookie(setCookie);
    expect(cookiePair1).toContain("hellopit_session=");

    const regBody = (await regRes.json()) as {
      user: { publicId: string; username: string; emailVerified: boolean; trustLevel: number };
      sessionPublicId: string;
    };
    expect(regBody.user.username).toBe("http_t03_u1");
    expect(regBody.user.emailVerified).toBe(false);
    expect(regBody.user.trustLevel).toBe(0);

    // 同一账户通过真实 HTTP 创建第二个会话
    const loginRes = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.10.0.2",
      },
      body: JSON.stringify({
        email: "http_t03_u1@example.com",
        password: "Password123!",
      }),
    });
    expect(loginRes.status).toBe(200);
    const cookiePair2 = extractSessionCookie(loginRes.headers.get("set-cookie"));
    const loginBody = (await loginRes.json()) as { sessionPublicId: string };

    // 未验证邮箱前访问 Member 私有会话接口应被 T04 门禁拦截返回 403 EMAIL_NOT_VERIFIED
    const unverifiedListRes = await fetch(`${server.baseUrl}/api/v1/auth/sessions`, {
      headers: { Cookie: cookiePair1 },
    });
    expect(unverifiedListRes.status).toBe(403);

    // 激活该测试账号邮箱以继续测试正式 Member 的会话查询与即时吊销逻辑
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW() WHERE public_id = $1",
      [regBody.user.publicId]
    );

    // 查询活跃会话（Session 1 与 Session 2 均在列且响应禁止公共缓存）
    const listRes = await fetch(`${server.baseUrl}/api/v1/auth/sessions`, {
      headers: { Cookie: cookiePair1 },
    });
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get("cache-control")).toContain("private");
    expect(listRes.headers.get("cache-control")).toContain("no-store");

    const listBody = (await listRes.json()) as {
      sessions: Array<{ publicId: string; isCurrent: boolean }>;
    };
    expect(listBody.sessions.length).toBe(2);

    // 使用 Session 1 吊销 Session 2
    const revokeRes = await fetch(
      `${server.baseUrl}/api/v1/auth/sessions/${loginBody.sessionPublicId}`,
      {
        method: "DELETE",
        headers: {
          Origin: server.baseUrl,
          Cookie: cookiePair1,
        },
      }
    );
    expect(revokeRes.status).toBe(200);

    // 被吊销的 Session 2 Cookie 立即失效返回 401
    const revokedCheck = await fetch(`${server.baseUrl}/api/v1/auth/sessions`, {
      headers: { Cookie: cookiePair2 },
    });
    expect(revokedCheck.status).toBe(401);

    // Session 1 执行 POST 登出后立即失效
    const logoutRes = await fetch(`${server.baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookiePair1,
      },
      body: "{}",
    });
    expect(logoutRes.status).toBe(200);

    const afterLogout = await fetch(`${server.baseUrl}/api/v1/auth/sessions`, {
      headers: { Cookie: cookiePair1 },
    });
    expect(afterLogout.status).toBe(401);
  });

  it("写接口应严格拦截缺失 Origin、跨站 Origin、非 JSON Content-Type 及 GET 状态变更", async () => {
    const missingOrigin = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "a@b.com", password: "Password123!" }),
    });
    expect(missingOrigin.status).toBe(403);

    const crossOrigin = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        Origin: "https://evil-site.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: "a@b.com", password: "Password123!" }),
    });
    expect(crossOrigin.status).toBe(403);

    const formSubmit = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "email=a@b.com&password=Password123!",
    });
    expect(formSubmit.status).toBe(415);

    const getLogout = await fetch(`${server.baseUrl}/api/v1/auth/logout`, {
      method: "GET",
    });
    expect(getLogout.status).toBe(405);

    const getResetConfirm = await fetch(
      `${server.baseUrl}/api/v1/auth/password-reset/confirm`,
      { method: "GET" }
    );
    expect(getResetConfirm.status).toBe(405);

    // 找回密码接口无论邮箱是否存在均返回 200 中性提示
    const resetReq = await fetch(`${server.baseUrl}/api/v1/auth/password-reset/request`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.10.0.55",
      },
      body: JSON.stringify({ email: "unknown-email@example.com" }),
    });
    expect(resetReq.status).toBe(200);
    expect(resetReq.headers.get("cache-control")).toContain("no-store");
  });

  it("登录、注册与重置密码简体中文 SSR 页面应正常响应", async () => {
    for (const [route, expectedText] of [
      ["/login", "登录 HelloPit"],
      ["/register", "注册 HelloPit 账户"],
      ["/reset-password", "找回或重置密码"],
    ] as const) {
      const res = await fetch(`${server.baseUrl}${route}`);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('lang="zh-CN"');
      expect(html).toContain(expectedText);
    }
  });
});
