import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issueUnsubscribeToken } from "@/modules/notification";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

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

describe("V2-T08 真实 Next.js HTTP 邮件偏好中心、GET 防预取与 RFC 8058 一键退订测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM email_unsubscribe_logs WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t08_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM email_unsubscribe_tokens WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t08_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM email_preferences WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t08_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 'http_t08_%'"
    );
    const keys = [
      ...(await redis.keys("*10.81.*")),
      ...(await redis.keys("cooldown:auth:*")),
      ...(await redis.keys("rl:auth:*")),
    ];
    if (keys.length > 0) await redis.del(...keys);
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

  it("偏好接口需已验证登录且禁止关闭 mandatory；GET 退订防预取零改动；POST 支持 RFC 8058 免登幂等退订", async () => {
    // 1. 匿名访问偏好接口返回 401
    const unauthPref = await fetch(`${server.baseUrl}/api/v1/notifications/email/preferences`);
    expect(unauthPref.status).toBe(401);

    // 2. 注册并激活用户
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.81.0.1",
      },
      body: JSON.stringify({
        email: "http_t08_u1@example.com",
        username: "http_t08_u1",
        password: "Password123!",
        turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const sessionCookie = extractCookiePair(getSetCookies(regRes), "hellopit_session");
    const regJson = (await regRes.json()) as { user: { publicId: string } };
    const acctRes = await pool.query<{ id: number }>(
      `UPDATE accounts SET email_verified_at = now() WHERE public_id = $1 RETURNING id`,
      [regJson.user.publicId]
    );
    const accountId = acctRes.rows[0]!.id;

    // 3. 验证 /settings/notifications/email 页面可访问且 GET API 返回 private, no-store
    const pageRes = await fetch(`${server.baseUrl}/settings/notifications/email`, {
      headers: { Cookie: sessionCookie },
    });
    expect(pageRes.status).toBe(200);
    expect(await pageRes.text()).toContain("邮件通知偏好中心");

    const prefGet = await fetch(`${server.baseUrl}/api/v1/notifications/email/preferences`, {
      headers: { Cookie: sessionCookie },
    });
    expect(prefGet.status).toBe(200);
    expect(prefGet.headers.get("cache-control")).toContain("no-store");
    const prefBody = (await prefGet.json()) as {
      preferences: { communityActivityEnabled: boolean; productUpdatesEnabled: boolean };
    };
    expect(prefBody.preferences.communityActivityEnabled).toBe(true);
    expect(prefBody.preferences.productUpdatesEnabled).toBe(false);

    // 4. 尝试关闭 mandatory 必须 400
    const badPut = await fetch(`${server.baseUrl}/api/v1/notifications/email/preferences`, {
      method: "PUT",
      headers: {
        Origin: server.baseUrl,
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ categories: ["mandatory"] }),
    });
    expect(badPut.status).toBe(400);

    // 5. 签发有效退订令牌与已过期令牌
    const { rawToken } = await issueUnsubscribeToken(db, {
      accountId,
      category: "community_activity",
    });

    // 5a. GET 页面和 API 模拟安全扫描器预取两次：必须严禁更改数据库状态
    const getApiRes = await fetch(
      `${server.baseUrl}/api/v1/notifications/email/unsubscribe?token=${encodeURIComponent(rawToken)}`
    );
    expect(getApiRes.status).toBe(200);
    expect(((await getApiRes.json()) as { alreadyUnsubscribed: boolean }).alreadyUnsubscribed).toBe(
      false
    );

    const getHtmlRes = await fetch(
      `${server.baseUrl}/email/unsubscribe?token=${encodeURIComponent(rawToken)}`
    );
    expect(getHtmlRes.status).toBe(200);
    expect(await getHtmlRes.text()).toContain("确认退订此类邮件");

    const prefAfterGet = await (
      await fetch(`${server.baseUrl}/api/v1/notifications/email/preferences`, {
        headers: { Cookie: sessionCookie },
      })
    ).json();
    expect(prefAfterGet.preferences.communityActivityEnabled).toBe(true);

    // 5b. RFC 8058 免登、无 Cookie、无 Origin 一键 POST 退订生效
    const rfcPost1 = await fetch(
      `${server.baseUrl}/api/v1/notifications/email/unsubscribe?token=${encodeURIComponent(rawToken)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "List-Unsubscribe=One-Click",
      }
    );
    expect(rfcPost1.status).toBe(200);
    expect(await rfcPost1.json()).toMatchObject({
      ok: true,
      unsubscribed: true,
      category: "community_activity",
      alreadyUnsubscribed: false,
    });

    // 重复 POST 幂等返回成功确认
    const rfcPost2 = await fetch(
      `${server.baseUrl}/api/v1/notifications/email/unsubscribe?token=${encodeURIComponent(rawToken)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }
    );
    expect(rfcPost2.status).toBe(200);
    expect(await rfcPost2.json()).toMatchObject({
      ok: true,
      unsubscribed: true,
      alreadyUnsubscribed: true,
    });

    const prefAfterPost = await (
      await fetch(`${server.baseUrl}/api/v1/notifications/email/preferences`, {
        headers: { Cookie: sessionCookie },
      })
    ).json();
    expect(prefAfterPost.preferences.communityActivityEnabled).toBe(false);

    // 6. 无效 Token 必须返回 400 INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN
    const invalidRes = await fetch(
      `${server.baseUrl}/api/v1/notifications/email/unsubscribe?token=not_existing_token_123456789`
    );
    expect(invalidRes.status).toBe(400);
    expect(((await invalidRes.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN"
    );
  });
});
