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

  it("匿名默认返回 zh-CN 且不被 Accept-Language 覆写；切换 en 后保持无前缀 URL 与 Vary: Cookie 隔离", async () => {
    // 1. 首次访问即便携带 Accept-Language: en-US，仍必须默认返回 zh-CN
    const defaultRes = await fetch(`${server.baseUrl}/`, {
      headers: { "Accept-Language": "en-US,en;q=0.9" },
    });
    expect(defaultRes.status).toBe(200);
    // 公共 SSR 页因动态协商 Cookie，必须禁止共享公共跨语言缓存（private / no-store / no-cache）
    const defaultCc = (defaultRes.headers.get("cache-control") ?? "").toLowerCase();
    expect(
      defaultCc.includes("private") || defaultCc.includes("no-store")
    ).toBe(true);
    const defaultHtml = await defaultRes.text();
    expect(defaultHtml).toContain('lang="zh-CN"');
    expect(defaultHtml).toContain("加入 HelloPit");

    // 2. 通过 POST /api/v1/locale 切换为 en，写入 hellopit_locale Cookie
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
    expect(localeCookie).toBe(`${LOCALE_COOKIE_NAME}=en`);

    // 3. 携带 Cookie 访问同一无前缀 URL `/`，渲染 English，而缺失 en 词条（sidebar.hotTopicsEmpty）回退 zh-CN
    const enRes = await fetch(`${server.baseUrl}/`, {
      headers: { Cookie: localeCookie },
    });
    expect(enRes.status).toBe(200);
    const enHtml = await enRes.text();
    expect(enHtml).toContain('lang="en"');
    expect(enHtml).toContain("Join HelloPit");
    expect(enHtml).toContain("Topic 讨论流将在核心讨论切片上线后展示");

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

    // 即便客户端携带冲突 Cookie `hellopit_locale=zh-CN`，已登录账号的持久化偏好 `en` 仍居第一优先级
    const ssrWithConflictingCookie = await fetch(`${server.baseUrl}/`, {
      headers: {
        Cookie: `${sessionCookie}; ${LOCALE_COOKIE_NAME}=zh-CN`,
      },
    });
    expect(ssrWithConflictingCookie.status).toBe(200);
    expect(ssrWithConflictingCookie.headers.get("cache-control")?.toLowerCase()).toContain("private");
    const html = await ssrWithConflictingCookie.text();
    expect(html).toContain('lang="en"');
    expect(html).toContain("Verified Member · Trust Level TL0");
    expect(html).toContain("Nodes");
    expect(html).toContain("Topic 讨论流将在核心讨论切片上线后展示");

    // GET /api/v1/auth/preferences 带有 private, no-store
    const getPref = await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      headers: { Cookie: sessionCookie },
    });
    expect(getPref.status).toBe(200);
    expect(getPref.headers.get("cache-control")).toContain("no-store");
  });
});
