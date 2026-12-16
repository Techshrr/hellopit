import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

describe("V2-T09 真实 Next.js HTTP 商家创建门槛、唯一 Owner 注销拦截与失联恢复测试", () => {
  const pool = createPool(databaseUrl);
  createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  const runSlug = `t09-http-${Date.now().toString(36)}`;

  async function cleanup() {
    await pool.query("DELETE FROM jurisdiction_policies WHERE country_code = 'CA'");
    await pool.query("DELETE FROM moderation_logs WHERE action = 'merchant_owner_recovery'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t09_%'");
    const keys = [
      ...(await redis.keys("*10.49.*")),
      ...(await redis.keys("cooldown:auth:*")),
      ...(await redis.keys("rl:auth:*")),
    ];
    if (keys.length > 0) await redis.del(...keys);
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
    await pool.query(
      `INSERT INTO jurisdiction_policies (country_code, individual_merchant_enabled, business_merchant_enabled, trade_enabled, minimum_age, privacy_request_sla_days, notes)
       VALUES ('CA', true, true, true, 18, 30, 'V2-T09 test country')
       ON CONFLICT (country_code) DO UPDATE SET business_merchant_enabled = true, individual_merchant_enabled = true`
    );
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

  async function registerVerified(username: string, email: string, ip: string) {
    const res = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({
        email,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(res.status).toBe(201);
    const cookie = extractCookiePair(getSetCookies(res), "hellopit_session");
    const json = (await res.json()) as { user: { publicId: string } };
    await pool.query(
      `UPDATE accounts SET email_verified_at = now() WHERE public_id = $1`,
      [json.user.publicId]
    );
    return { cookie, publicId: json.user.publicId };
  }

  it("地区未开放拦截 403，创建企业商家后唯一 Owner 自助注销返回 409 LAST_MERCHANT_OWNER_CANNOT_DELETE，Admin 可恢复所有权", async () => {
    const owner = await registerVerified("http_t09_own", "http_t09_own@example.com", "10.49.0.1");
    const succ = await registerVerified("http_t09_suc", "http_t09_suc@example.com", "10.49.0.2");
    const admin = await registerVerified("http_t09_adm", "http_t09_adm@example.com", "10.49.0.3");
    await pool.query("UPDATE accounts SET role = 'admin' WHERE public_id = $1", [admin.publicId]);

    // 1. 未声明地区直接申领 -> 403 JURISDICTION_RESTRICTED
    const deniedRes = await fetch(`${server.baseUrl}/api/v1/merchants`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: owner.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        merchantType: "business",
        displayName: "测试无地区商家",
        slug: `${runSlug}-fail`,
      }),
    });
    expect(deniedRes.status).toBe(403);
    expect(await deniedRes.text()).toContain("JURISDICTION_RESTRICTED");

    // 2. 设置申报国家 CA 后成功创建企业商家草稿
    const prefRes = await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        Cookie: owner.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ residenceCountryCode: "CA" }),
    });
    expect(prefRes.status).toBe(200);

    const createRes = await fetch(`${server.baseUrl}/api/v1/merchants`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: owner.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        merchantType: "business",
        displayName: "HTTP 企业测试商家",
        slug: runSlug,
        registrationCountryCode: "CA",
      }),
    });
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      merchant: { publicId: string; slug: string };
    };

    // 3. 唯一 Owner 重认证后尝试注销账号 -> 409 LAST_MERCHANT_OWNER_CANNOT_DELETE
    const reauthRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: owner.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(reauthRes.status).toBe(200);

    const delBlockedRes = await fetch(`${server.baseUrl}/api/v1/auth/account/delete`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: owner.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(delBlockedRes.status).toBe(409);
    expect(await delBlockedRes.text()).toContain("LAST_MERCHANT_OWNER_CANNOT_DELETE");

    // 4. 非 Admin 禁访 owner-recovery；Admin 未重验证返回 403 REAUTH_REQUIRED；重验证后可执行恢复并记录审计日志
    const nonAdminRec = await fetch(
      `${server.baseUrl}/api/v1/admin/merchants/${createdJson.merchant.publicId}/owner-recovery`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: owner.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          newOwnerAccountPublicId: succ.publicId,
          reason: "Unauthorized recovery",
        }),
      }
    );
    expect(nonAdminRec.status).toBe(403);

    const adminNoReauthRec = await fetch(
      `${server.baseUrl}/api/v1/admin/merchants/${createdJson.merchant.publicId}/owner-recovery`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: admin.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          newOwnerAccountPublicId: succ.publicId,
          revokeLostOwnerAccountPublicId: owner.publicId,
          reason: "HTTP test Admin owner recovery without reauth",
        }),
      }
    );
    expect(adminNoReauthRec.status).toBe(403);
    expect(((await adminNoReauthRec.json()) as { error: { code: string } }).error.code).toBe(
      "REAUTH_REQUIRED"
    );

    const reauthAdmRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: admin.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(reauthAdmRes.status).toBe(200);

    const adminRec = await fetch(
      `${server.baseUrl}/api/v1/admin/merchants/${createdJson.merchant.publicId}/owner-recovery`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: admin.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          newOwnerAccountPublicId: succ.publicId,
          revokeLostOwnerAccountPublicId: owner.publicId,
          reason: "HTTP test Admin owner recovery",
        }),
      }
    );
    expect(adminRec.status).toBe(200);
  });
});
