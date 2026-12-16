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

describe("V2-T06 真实 Next.js HTTP 隐私中心、恢复态入口、失白名单零发信与 Admin 审核测试", () => {
  const pool = createPool(databaseUrl);
  createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM privacy_export_jobs WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t06_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM privacy_requests WHERE details LIKE '%[HTTP-T06]%' OR requester_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t06_%')"
    );
    await pool.query("DELETE FROM moderation_logs WHERE action LIKE 'privacy_request_%' AND reason LIKE '%[HTTP-T06]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t06_%'");
    const keys = [
      ...(await redis.keys("*10.46.*")),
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

  it("页面与接口强制 no-store；失白名单公开提交走人工渠道；普通会员禁止访问 Admin 隐私队列", async () => {
    // 1. SSR 公开页正常可打开
    const pageRes = await fetch(`${server.baseUrl}/legal/privacy-requests`);
    expect(pageRes.status).toBe(200);
    expect(await pageRes.text()).toContain("隐私权利请求与个人数据导出中心");

    // 2. 非白名单公开提交：返回 201 + manual_compliance_delivery + trackingReceiptCode
    const pubRes = await fetch(`${server.baseUrl}/api/v1/legal/privacy-requests/public`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "http_t06_blocked@blocked-domain.invalid",
        requestType: "access",
        details: "[HTTP-T06] 失白名单公开请求",
      }),
    });
    expect(pubRes.status).toBe(201);
    expect(pubRes.headers.get("cache-control")).toContain("no-store");
    const pubJson = (await pubRes.json()) as {
      emailVerificationSent: boolean;
      trackingReceiptCode: string;
      request: { publicId: string; deliveryChannel: string; status: string };
    };
    expect(pubJson.emailVerificationSent).toBe(false);
    expect(pubJson.request.deliveryChannel).toBe("manual_compliance_delivery");
    expect(pubJson.trackingReceiptCode).toBeTruthy();

    // 凭跟踪凭据查询状态
    const statusRes = await fetch(`${server.baseUrl}/api/v1/legal/privacy-requests/public/status`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({
        requestPublicId: pubJson.request.publicId,
        receiptCode: pubJson.trackingReceiptCode,
      }),
    });
    expect(statusRes.status).toBe(200);
    const statusText = await statusRes.text();
    expect(statusText).not.toContain("internalNotes");

    // 3. 登录成员发起个人请求，且非 Admin 禁访 Admin 接口
    const member = await registerVerified("http_t06_mem", "http_t06_mem@example.com", "10.46.0.1");
    const admin = await registerVerified("http_t06_adm", "http_t06_adm@example.com", "10.46.0.2");
    await pool.query("UPDATE accounts SET role = 'admin' WHERE public_id = $1", [admin.publicId]);

    const myCreateRes = await fetch(`${server.baseUrl}/api/v1/legal/privacy-requests`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requestType: "export",
        details: "[HTTP-T06] 已登录发起导出",
      }),
    });
    expect(myCreateRes.status).toBe(201);
    const myCreateJson = (await myCreateRes.json()) as {
      request: { publicId: string; deliveryChannel: string };
    };

    // 未重认证下载导出包必须被 403 REAUTH_REQUIRED 拦截
    const exportDenied = await fetch(
      `${server.baseUrl}/api/v1/legal/privacy-requests/${myCreateJson.request.publicId}/export`,
      { headers: { Cookie: member.cookie } }
    );
    expect(exportDenied.status).toBe(403);
    expect(await exportDenied.text()).toContain("REAUTH_REQUIRED");

    const nonAdminRes = await fetch(`${server.baseUrl}/api/v1/admin/privacy-requests`, {
      headers: { Cookie: member.cookie },
    });
    expect(nonAdminRes.status).toBe(403);

    // 4. Admin 审批公开人工交付请求 -> 写入 moderation_logs，且跟踪查询严禁泄露 internalNotes
    const admUpdRes = await fetch(
      `${server.baseUrl}/api/v1/admin/privacy-requests/${pubJson.request.publicId}`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: admin.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          status: "completed",
          resolutionSummary: "已通过人工合规渠道交付说明",
          internalNotes: "ADMIN_CONFIDENTIAL_DO_NOT_EXPOSED",
          reason: "[HTTP-T06] Admin completes manual privacy delivery",
        }),
      }
    );
    expect(admUpdRes.status).toBe(200);

    const statusAfter = await fetch(`${server.baseUrl}/api/v1/legal/privacy-requests/public/status`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({
        requestPublicId: pubJson.request.publicId,
        receiptCode: pubJson.trackingReceiptCode,
      }),
    });
    expect(statusAfter.status).toBe(200);
    const afterText = await statusAfter.text();
    expect(afterText).toContain("已通过人工合规渠道交付说明");
    expect(afterText).not.toContain("ADMIN_CONFIDENTIAL_DO_NOT_EXPOSED");
  });
});
