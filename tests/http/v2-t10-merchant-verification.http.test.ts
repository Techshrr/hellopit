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

const PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00,
]).toString("base64");

describe("V2-T10 真实 Next.js HTTP 认证材料上传、Admin 审核查阅、主动退出与 TL 独立性测试", () => {
  const pool = createPool(databaseUrl);
  createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  const runSlug = `t10-http-${Date.now().toString(36)}`;

  async function cleanup() {
    await pool.query("DELETE FROM jurisdiction_policies WHERE country_code = 'AU'");
    await pool.query(
      "DELETE FROM moderation_logs WHERE action LIKE 'merchant_%' AND reason LIKE '%[HTTP-T10]%'"
    );
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t10_%'");
    const keys = [
      ...(await redis.keys("*10.50.*")),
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
       VALUES ('AU', true, true, true, 18, 30, 'V2-T10 HTTP test AU')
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
    await pool.query("UPDATE accounts SET email_verified_at = now() WHERE public_id = $1", [
      json.user.publicId,
    ]);
    return { cookie, publicId: json.user.publicId };
  }

  it("上传加密敏件、提交审核、Admin 短时读取留痕、核验通过后 TL 保持 TL0 以及 Owner 主动退出", async () => {
    const owner = await registerVerified("http_t10_own", "http_t10_own@example.com", "10.50.0.1");
    const admin = await registerVerified("http_t10_adm", "http_t10_adm@example.com", "10.50.0.2");
    await pool.query("UPDATE accounts SET role = 'admin' WHERE public_id = $1", [admin.publicId]);

    await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      method: "PATCH",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ residenceCountryCode: "AU" }),
    });

    const createRes = await fetch(`${server.baseUrl}/api/v1/merchants`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        merchantType: "business",
        displayName: "AU 认证云商",
        slug: runSlug,
        registrationCountryCode: "AU",
      }),
    });
    expect(createRes.status).toBe(201);
    const { merchant } = (await createRes.json()) as { merchant: { publicId: string } };

    // 1. 上传认证敏件并确认不返回公开 URL
    const evRes = await fetch(`${server.baseUrl}/api/v1/merchants/${merchant.publicId}/evidence`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ evidenceType: "business_license", contentBase64: PNG_BASE64 }),
    });
    expect(evRes.status).toBe(201);
    const evText = await evRes.text();
    expect(evText).not.toContain("https://cdn.");
    const { evidence } = JSON.parse(evText) as { evidence: { publicId: string } };

    // 2. 提交审核
    const subRes = await fetch(
      `${server.baseUrl}/api/v1/merchants/${merchant.publicId}/applications/submit`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ summaryNote: "正式营业执照申请" }),
      }
    );
    expect(subRes.status).toBe(201);
    const { application } = (await subRes.json()) as { application: { publicId: string } };

    // 3. 非 Admin 禁止读取私有敏件接口，Admin 可读且返回 no-store
    const nonAdminRead = await fetch(
      `${server.baseUrl}/api/v1/admin/merchant-evidences/${evidence.publicId}?reason=test`,
      { headers: { Cookie: owner.cookie } }
    );
    expect(nonAdminRead.status).toBe(403);

    const adminRead = await fetch(
      `${server.baseUrl}/api/v1/admin/merchant-evidences/${evidence.publicId}?reason=${encodeURIComponent("[HTTP-T10] 人工核验营业执照")}`,
      { headers: { Cookie: admin.cookie } }
    );
    expect(adminRead.status).toBe(200);
    expect(adminRead.headers.get("cache-control")).toContain("no-store");
    expect(adminRead.headers.get("content-type")).toBe("image/png");

    // 4. Admin 核验通过 -> TL 仍为 0
    const decRes = await fetch(
      `${server.baseUrl}/api/v1/admin/merchant-applications/${application.publicId}/decision`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "verified", notes: "[HTTP-T10] 核验材料合格通过" }),
      }
    );
    expect(decRes.status).toBe(200);
    const decJson = (await decRes.json()) as { operatingStatus: string };
    expect(decJson.operatingStatus).toBe("verified");

    const meRes = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: owner.cookie },
    });
    const meJson = (await meRes.json()) as { user: { trustLevel: number } };
    expect(meJson.user.trustLevel).toBe(0);

    // 5. 支持浏览器 multipart/form-data 上传（同源 CSRF 校验且拒绝 text/plain）
    const formData = new FormData();
    formData.append("evidenceType", "tax_registration");
    formData.append(
      "file",
      new Blob([Buffer.from(PNG_BASE64, "base64")], { type: "image/png" }),
      "tax.png"
    );
    const multipartRes = await fetch(
      `${server.baseUrl}/api/v1/merchants/${merchant.publicId}/evidence`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: owner.cookie },
        body: formData,
      }
    );
    expect(multipartRes.status).toBe(201);

    const badCtRes = await fetch(
      `${server.baseUrl}/api/v1/merchants/${merchant.publicId}/evidence`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: owner.cookie,
          "Content-Type": "text/plain",
        },
        body: "not-allowed",
      }
    );
    expect(badCtRes.status).toBe(415);

    // 6. Owner 主动退出 -> Withdrawn
    const wdRes = await fetch(`${server.baseUrl}/api/v1/merchants/${merchant.publicId}/withdraw`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "[HTTP-T10] 商家业务调整主动退出" }),
    });
    expect(wdRes.status).toBe(200);
    expect((await wdRes.json()) as { operatingStatus: string }).toMatchObject({
      operatingStatus: "withdrawn",
    });
  });
});
