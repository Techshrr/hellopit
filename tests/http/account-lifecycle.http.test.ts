import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "@/shared/db";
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

describe("T06 真实 Next.js HTTP 个人主页重定向、换绑邮箱与注销测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 'http_t06_%' OR email_lower LIKE 'http_t06_%'"
    );
    const keys = [
      ...(await redis.keys("*10.61.*")),
      ...(await redis.keys("*http_t06_*")),
      ...(await redis.keys("cooldown:auth:email-change:*")),
      ...(await redis.keys("rl:auth:email-change:*")),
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

  it("真实 HTTP 应支持改名后 /u/<old> 308 重定向、双阶段换绑邮箱及账号注销立即 401", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.61.0.1",
      },
      body: JSON.stringify({
        email: "http_t06_u1@example.com",
        username: "http_t06_old",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));
    const regJson = (await regRes.json()) as { user: { publicId: string } };

    // 激活账号邮箱
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW() WHERE public_id = $1",
      [regJson.user.publicId]
    );

    // 改名为 http_t06_new
    const renameRes = await fetch(`${server.baseUrl}/api/v1/auth/username`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ newUsername: "http_t06_new" }),
    });
    expect(renameRes.status).toBe(200);

    // 访问旧主页 /u/http_t06_old 必须返回 308 永久重定向到 /u/http_t06_new
    const oldProfileRes = await fetch(`${server.baseUrl}/u/http_t06_old`, {
      redirect: "manual",
    });
    expect(oldProfileRes.status).toBe(308);
    expect(oldProfileRes.headers.get("location")).toContain("/u/http_t06_new");

    // 访问新主页返回 200 SSR
    const newProfileRes = await fetch(`${server.baseUrl}/u/http_t06_new`);
    expect(newProfileRes.status).toBe(200);
    const newProfileHtml = await newProfileRes.text();
    expect(newProfileHtml).toContain("http_t06_new");
    expect(newProfileHtml).not.toContain(regJson.user.publicId);

    // 不存在的用户名返回 404
    const missingProfile = await fetch(`${server.baseUrl}/u/http_t06_nonexistent`);
    expect(missingProfile.status).toBe(404);

    // 重验证后申请换绑邮箱 -> 注入待验证换绑 Token -> GET 落地页 + POST 确认换绑
    const reauthRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(reauthRes.status).toBe(200);

    const reqChangeRes = await fetch(`${server.baseUrl}/api/v1/auth/email-change/request`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.61.0.2",
        Cookie: cookie,
      },
      body: JSON.stringify({ newEmail: "http_t06_newmail@example.com" }),
    });
    expect(reqChangeRes.status).toBe(200);

    const acctRow = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE public_id = $1",
      [regJson.user.publicId]
    );
    const rawChangeToken = generateOpaqueToken(32);
    await pool.query(
      `INSERT INTO auth_tokens (account_id, purpose, token_hash, target_email, expires_at)
       VALUES ($1, 'email_change', $2, 'http_t06_newmail@example.com', NOW() + INTERVAL '30 minutes')`,
      [acctRow.rows[0]!.id, hashSecretToken(rawChangeToken)]
    );

    const changePage = await fetch(
      `${server.baseUrl}/verify-email-change?token=${encodeURIComponent(rawChangeToken)}`
    );
    expect(changePage.status).toBe(200);
    expect(await changePage.text()).toContain("确认更换绑定邮箱");

    const confirmChangeRes = await fetch(`${server.baseUrl}/api/v1/auth/email-change/confirm`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: rawChangeToken }),
    });
    expect(confirmChangeRes.status).toBe(200);

    // 执行账号注销
    const delRes = await fetch(`${server.baseUrl}/api/v1/auth/account/delete`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: "{}",
    });
    expect(delRes.status).toBe(200);

    // 旧 Cookie 立刻返回 401
    const meAfterDel = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: cookie },
    });
    expect(meAfterDel.status).toBe(401);

    // 注销用户公开页展示匿名身份
    const deletedProfileRes = await fetch(`${server.baseUrl}/u/http_t06_new`);
    expect(deletedProfileRes.status).toBe(200);
    expect(await deletedProfileRes.text()).toContain("已注销用户");
  });
});
