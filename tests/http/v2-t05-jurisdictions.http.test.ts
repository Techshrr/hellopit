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

describe("V2-T05 真实 Next.js HTTP 地区准入查询、Admin 配置审计与偏好联动测试", () => {
  const pool = createPool(databaseUrl);
  createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM jurisdiction_policies WHERE country_code IN ('DE', 'XX')");
    await pool.query("DELETE FROM moderation_logs WHERE target_public_id IN ('DE', 'XX')");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t05_%'");
    const keys = [
      ...(await redis.keys("*10.45.*")),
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

  it("公开查询未配置地区默认全关且零泄露备注，非 Admin 禁止写配置，Admin 写入同步审计与公开查询", async () => {
    // 1. 公开只读查询：非法代码 400，未配置地区全关且 Cache-Control=private, no-store
    const badRes = await fetch(`${server.baseUrl}/api/v1/legal/jurisdictions/check?countryCode=ZZZ`);
    expect(badRes.status).toBe(400);

    const checkBefore = await fetch(
      `${server.baseUrl}/api/v1/legal/jurisdictions/check?countryCode=de`
    );
    expect(checkBefore.status).toBe(200);
    expect(checkBefore.headers.get("cache-control")).toContain("no-store");
    const beforeData = (await checkBefore.json()) as {
      policy: Record<string, unknown>;
    };
    expect(beforeData.policy).toMatchObject({
      countryCode: "DE",
      configured: false,
      individualMerchantEnabled: false,
      businessMerchantEnabled: false,
      tradeEnabled: false,
    });

    // 2. 普通会员与 Admin 账号
    const member = await registerVerified("http_t05_user", "http_t05_user@example.com", "10.45.0.1");
    const admin = await registerVerified("http_t05_adm", "http_t05_adm@example.com", "10.45.0.2");
    await pool.query("UPDATE accounts SET role = 'admin' WHERE username_lower = 'http_t05_adm'");

    // 普通成员禁止访问 Admin 地区开关接口
    const forbiddenRes = await fetch(`${server.baseUrl}/api/v1/admin/jurisdictions`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        countryCode: "DE",
        individualMerchantEnabled: true,
        businessMerchantEnabled: true,
        tradeEnabled: true,
        reason: "Unauthorized attempt",
      }),
    });
    expect(forbiddenRes.status).toBe(403);

    // 3. Admin 更新 DE 配置并记录审计日志
    const upsertRes = await fetch(`${server.baseUrl}/api/v1/admin/jurisdictions`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: admin.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        countryCode: "de",
        individualMerchantEnabled: true,
        businessMerchantEnabled: false,
        tradeEnabled: true,
        minimumAge: 18,
        privacyRequestSlaDays: 30,
        notes: "SECRET_INTERNAL_RISK_NOTE",
        reason: "Open DE for individual merchant test",
      }),
    });
    expect(upsertRes.status).toBe(200);

    const logCheck = await pool.query<{ action: string }>(
      "SELECT action FROM moderation_logs WHERE target_type = 'jurisdiction' AND target_public_id = 'DE'"
    );
    expect(logCheck.rows[0]?.action).toBe("jurisdiction_policy_upsert");

    // 4. 公开查询立即可见更新，但严禁泄露内部 notes
    const checkAfter = await fetch(
      `${server.baseUrl}/api/v1/legal/jurisdictions/check?countryCode=DE`
    );
    expect(checkAfter.status).toBe(200);
    const afterText = await checkAfter.text();
    expect(afterText).not.toContain("SECRET_INTERNAL_RISK_NOTE");
    const afterJson = JSON.parse(afterText) as {
      policy: {
        individualMerchantEnabled: boolean;
        businessMerchantEnabled: boolean;
        minimumAge: number | null;
      };
    };
    expect(afterJson.policy.individualMerchantEnabled).toBe(true);
    expect(afterJson.policy.businessMerchantEnabled).toBe(false);
    expect(afterJson.policy.minimumAge).toBe(18);

    // 5. 普通用户可在 /api/v1/auth/preferences 更新个人声明居住国家
    const prefRes = await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ residenceCountryCode: "DE" }),
    });
    expect(prefRes.status).toBe(200);
    const prefJson = (await prefRes.json()) as {
      preferences: { residenceCountryCode: string | null };
    };
    expect(prefJson.preferences.residenceCountryCode).toBe("DE");
  });
});
