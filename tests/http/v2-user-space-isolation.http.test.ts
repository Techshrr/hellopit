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

describe("公开个人主页隐私边界、bio 读写及个人中心/账号设置 8 子路由集成测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_uinfo_%'");
    const keys = [
      ...(await redis.keys("*10.139.*")),
      ...(await redis.keys("*http_uinfo_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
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

  it("公开个人主页绝不暴露邮箱或内部编号；/api/v1/auth/profile 可读写 bio，/center 与 8 个 /settings/* 路由均可达", async () => {
    const username = "http_uinfo_demo";
    const secretEmail = "http_uinfo_secret_mail@example.com";
    const res = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.139.0.1",
      },
      body: JSON.stringify({
        email: secretEmail,
        username,
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(res.status).toBe(201);
    const cookie = extractSessionCookie(res.headers.get("set-cookie"));
    const json = (await res.json()) as { user: { publicId: string } };
    const publicId = json.user.publicId;

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id = $1",
      [publicId]
    );

    const bioText = "专注于分布式存储与基础设施工程实践。";
    const patchRes = await fetch(`${server.baseUrl}/api/v1/auth/profile`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ bio: bioText }),
    });
    expect(patchRes.status).toBe(200);
    expect(await patchRes.json()).toMatchObject({
      ok: true,
      profile: { bio: bioText },
    });

    const getRes = await fetch(`${server.baseUrl}/api/v1/auth/profile`, {
      headers: { Cookie: cookie },
    });
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toMatchObject({
      profile: { bio: bioText },
    });

    // 匿名访问公开个人主页：正常显示 bio，严禁出现私密邮箱、publicId 或「登录设备」等私人信息
    const profileRes = await fetch(`${server.baseUrl}/u/${username}`);
    expect(profileRes.status).toBe(200);
    const profileHtml = await profileRes.text();
    expect(profileHtml).toContain(username);
    expect(profileHtml).toContain(bioText);
    expect(profileHtml).not.toContain(secretEmail);
    expect(profileHtml).not.toContain(publicId);
    expect(profileHtml).not.toContain("活跃登录会话");

    // 个人中心 + 账号设置 8 个独立分类路由均可正常渲染（200）且去除晦涩术语
    const protectedRoutes = [
      "/center",
      "/settings",
      "/settings/profile",
      "/settings/security",
      "/settings/connections",
      "/settings/sessions",
      "/settings/notifications",
      "/settings/region",
      "/settings/privacy",
      "/settings/delete-account",
    ];
    for (const route of protectedRoutes) {
      const r = await fetch(`${server.baseUrl}${route}`, {
        headers: { Cookie: cookie },
        redirect: "manual",
      });
      expect(r.status, `Route ${route} should render 200`).toBe(200);
    }

    const sessionsHtml = await (
      await fetch(`${server.baseUrl}/settings/sessions`, {
        headers: { Cookie: cookie },
      })
    ).text();
    expect(sessionsHtml).toContain("登录设备");
    expect(sessionsHtml).not.toContain("活跃登录会话");

    const connectionsHtml = await (
      await fetch(`${server.baseUrl}/settings/connections`, {
        headers: { Cookie: cookie },
      })
    ).text();
    expect(connectionsHtml).toContain("登录方式");
    expect(connectionsHtml).not.toContain("多方式登录凭据与安全绑定");
  });
});
