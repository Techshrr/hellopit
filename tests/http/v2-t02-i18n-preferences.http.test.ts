import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { LOCALE_COOKIE_NAME } from "@/shared/i18n";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractCookiePair(setCookieHeader: string | null, name: string): string {
  if (!setCookieHeader) return "";
  for (const part of setCookieHeader.split(/,(?=[^;]+=)/)) {
    const first = part.trim().split(";")[0]?.trim() ?? "";
    if (first.startsWith(`${name}=`)) {
      return first;
    }
  }
  return "";
}

describe("V2-T02 真实 Next.js HTTP 无前缀多语种协商、缓存隔离与账户偏好测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t02_%'");
    const keys = [
      ...(await redis.keys("*10.22.*")),
      ...(await redis.keys("*http_t02_*")),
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
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t02_%'");
    const keys = [
      ...(await redis.keys("*10.22.*")),
      ...(await redis.keys("*http_t02_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("匿名与已登录均统一渲染简体中文界面，忽略 Accept-Language 与历史 en Cookie 且不存在 /en/ 前缀", async () => {
    // 1. 首次访问即便携带 Accept-Language: en-US，仍必须默认返回 zh-CN
    const defaultRes = await fetch(`${server.baseUrl}/`, {
      headers: { "Accept-Language": "en-US,en;q=0.9" },
    });
    expect(defaultRes.status).toBe(200);
    const defaultCc = (defaultRes.headers.get("cache-control") ?? "").toLowerCase();
    expect(
      defaultCc.includes("private") || defaultCc.includes("no-store")
    ).toBe(true);
    const defaultHtml = await defaultRes.text();
    expect(defaultHtml).toContain('lang="zh-CN"');
    expect(defaultHtml).toContain("加入 HelloPit");

    // 2. 通过 POST /api/v1/locale 请求 en 也会在当前版本收口固定为 zh-CN
    const switchRes = await fetch(`${server.baseUrl}/api/v1/locale`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ locale: "en" }),
    });
    expect(switchRes.status).toBe(200);
    expect(switchRes.headers.get("cache-control")).toContain("no-store");
    const localeCookie = extractCookiePair(switchRes.headers.get("set-cookie"), LOCALE_COOKIE_NAME);
    expect(localeCookie).toBe(`${LOCALE_COOKIE_NAME}=zh-CN`);

    // 3. 即使显式携带 en Cookie 访问，SSR 仍始终输出纯简体中文
    const forcedZhRes = await fetch(`${server.baseUrl}/`, {
      headers: { Cookie: `${LOCALE_COOKIE_NAME}=en` },
    });
    expect(forcedZhRes.status).toBe(200);
    const forcedZhHtml = await forcedZhRes.text();
    expect(forcedZhHtml).toContain('lang="zh-CN"');
    expect(forcedZhHtml).toContain("加入 HelloPit");
    expect(forcedZhHtml).toContain("暂无热门帖子，欢迎发布首个讨论");

    // 4. 不应存在 /en/ 前缀路由
    const prefixRes = await fetch(`${server.baseUrl}/en/`);
    expect(prefixRes.status).toBe(404);
  });

  it("未验证账户调 PATCH /api/v1/auth/preferences 返回 403；已验证账户持久化优先于 Cookie", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.22.0.1",
      },
      body: JSON.stringify({
        email: "http_t02_u1@example.com",
        username: "http_t02_u1",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const sessionCookie = extractCookiePair(
      regRes.headers.get("set-cookie"),
      "hellopit_session"
    );

    // 未验证账户禁止修改偏好
    const unverifiedPatch = await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ locale: "en", timeZone: "Asia/Hong_Kong" }),
    });
    expect(unverifiedPatch.status).toBe(403);
    const unverifiedBody = (await unverifiedPatch.json()) as { error: { code: string } };
    expect(unverifiedBody.error.code).toBe("EMAIL_NOT_VERIFIED");

    // 激活邮箱后更新偏好
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW() WHERE username_lower = 'http_t02_u1'"
    );

    const invalidTzRes = await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ timeZone: "Invalid/Zone_Name" }),
    });
    expect(invalidTzRes.status).toBe(400);

    const validPatch = await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        locale: "en",
        timeZone: "Asia/Hong_Kong",
        residenceCountryCode: "hk",
      }),
    });
    expect(validPatch.status).toBe(200);
    expect(validPatch.headers.get("cache-control")).toContain("no-store");
    const patchJson = (await validPatch.json()) as {
      ok: boolean;
      preferences: { locale: string; timeZone: string; residenceCountryCode: string | null };
    };
    expect(patchJson.preferences).toEqual({
      locale: "en",
      timeZone: "Asia/Hong_Kong",
      residenceCountryCode: "HK",
    });

    // SSR 始终保持纯简体中文展示，同时保留时区与地区持久化
    const ssrWithConflictingCookie = await fetch(`${server.baseUrl}/`, {
      headers: {
        Cookie: `${sessionCookie}; ${LOCALE_COOKIE_NAME}=en`,
      },
    });
    expect(ssrWithConflictingCookie.status).toBe(200);
    expect(ssrWithConflictingCookie.headers.get("cache-control")?.toLowerCase()).toContain("private");
    const html = await ssrWithConflictingCookie.text();
    expect(html).toContain('lang="zh-CN"');
    expect(html).toContain("已验证会员 · 信任等级 0 级");
    expect(html).toContain("社区版块");
    expect(html).toContain("暂无热门帖子，欢迎发布首个讨论");

    // GET /api/v1/auth/preferences 带有 private, no-store
    const getPref = await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      headers: { Cookie: sessionCookie },
    });
    expect(getPref.status).toBe(200);
    expect(getPref.headers.get("cache-control")).toContain("no-store");
  });
});
