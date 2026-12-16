import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapEmailDomainAllowlist } from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import { seedTaxonomy } from "@/modules/taxonomy";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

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

describe("V2-T17 统一 Admin 治理台、Moderator 越权隔离、高敏重验证门禁与全审计回归测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_t17_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool: Pool;
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  const shortKey = Date.now().toString(36).slice(-5);

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    const db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const keys = await redis.keys("*10.57.*");
    if (keys.length > 0) await redis.del(...keys);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "t17-http",
        reason: "V2-T17 HTTP test",
        source: "test_setup",
      }
    );
    await upsertJurisdictionPolicy(
      { db },
      {
        countryCode: "JP",
        individualMerchantEnabled: true,
        businessMerchantEnabled: true,
        tradeEnabled: true,
        minimumAge: 18,
        privacyRequestSlaDays: 30,
        notes: "V2-T17 HTTP JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t17-tab", name: "T17频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t17-tab", slug: "http-t17-trade", name: "T17交易", isTradeEnabled: true, sortOrder: 1 },
      ],
    });
    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await redis.quit().catch(() => redis.disconnect());
    await pool?.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  async function registerVerified(prefix: string, ip: string, role: "member" | "moderator" | "admin") {
    const username = `t17_${prefix}_${shortKey}`;
    const email = `${username}@example.com`;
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
      `UPDATE accounts SET email_verified_at = now(), residence_country_code = 'JP', role = $1, trust_level = 3 WHERE public_id = $2`,
      [role, json.user.publicId]
    );
    return { username, cookie, publicId: json.user.publicId };
  }

  it("Moderator 与普通 Member 严禁越权进入 /admin 或调用 /api/v1/admin/*；Admin 高敏操作须重验证、强制理由与完整审计", async () => {
    const member = await registerVerified("mem", "10.57.1.1", "member");
    const moderator = await registerVerified("mod", "10.57.1.2", "moderator");
    const admin = await registerVerified("adm", "10.57.1.3", "admin");
    const owner = await registerVerified("own", "10.57.1.4", "member");
    const backup = await registerVerified("bak", "10.57.1.5", "member");

    // 1. Moderator & Member 越权访问 /admin 页面均展示 403 无权文案
    for (const actorCookie of [member.cookie, moderator.cookie]) {
      const pageRes = await fetch(`${server.baseUrl}/admin`, {
        headers: { Cookie: actorCookie },
      });
      expect(pageRes.status).toBe(200);
      expect(await pageRes.text()).toContain("403 无权访问超级管理员后台");
    }

    // 2. Moderator & Member 越权访问全部 /api/v1/admin/* 端点均被拒 403
    const adminEndpoints: Array<{ method: "GET" | "POST"; path: string; body?: unknown }> = [
      { method: "GET", path: "/api/v1/admin/configs" },
      { method: "GET", path: "/api/v1/admin/email-allowlist" },
      { method: "POST", path: "/api/v1/admin/email-allowlist", body: { domain: "bad.test", reason: "test" } },
      { method: "GET", path: "/api/v1/admin/jurisdictions" },
      { method: "POST", path: "/api/v1/admin/jurisdictions", body: { countryCode: "US", reason: "test" } },
      { method: "GET", path: "/api/v1/admin/legal/documents" },
      { method: "GET", path: "/api/v1/admin/privacy-requests" },
      { method: "GET", path: "/api/v1/admin/merchant-applications" },
      { method: "GET", path: "/api/v1/admin/moderation/reviews" },
      { method: "POST", path: "/api/v1/admin/merchants/fake/status", body: { nextStatus: "suspended", reason: "x" } },
      { method: "POST", path: "/api/v1/admin/merchants/fake/owner-recovery", body: { newOwnerAccountPublicId: backup.publicId, reason: "xxxxx" } },
    ];

    for (const actorCookie of [member.cookie, moderator.cookie]) {
      for (const ep of adminEndpoints) {
        const res = await fetch(`${server.baseUrl}${ep.path}`, {
          method: ep.method,
          headers: {
            Origin: server.baseUrl,
            Cookie: actorCookie,
            ...(ep.body ? { "Content-Type": "application/json" } : {}),
          },
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        expect(res.status, `${ep.method} ${ep.path} must forbid non-admin`).toBe(403);
      }
    }

    // 创建一个已认证企业商家用于测试 Admin 状态切换与失联 Owner 恢复
    const merchRes = await fetch(`${server.baseUrl}/api/v1/merchants`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        merchantType: "business",
        slug: `t17-corp-${shortKey}`,
        displayName: "T17 管理测试企业",
        registrationCountryCode: "JP",
        operatingCountryCode: "JP",
        legalName: "T17 Corp",
      }),
    });
    expect(merchRes.status).toBe(201);
    const merchId = ((await merchRes.json()) as { merchant: { publicId: string } }).merchant.publicId;

    const appRes = await fetch(`${server.baseUrl}/api/v1/merchants/${merchId}/applications/submit`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const appId = ((await appRes.json()) as { application: { publicId: string } }).application.publicId;

    await fetch(`${server.baseUrl}/api/v1/admin/merchant-applications/${appId}/decision`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "verified", notes: "T17 审批通过" }),
    });

    // 3. 高敏操作未重验证时返回 403 REAUTH_REQUIRED
    const noReauthStatusRes = await fetch(`${server.baseUrl}/api/v1/admin/merchants/${merchId}/status`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ nextStatus: "suspended", reason: "未重验证测试" }),
    });
    expect(noReauthStatusRes.status).toBe(403);
    expect(((await noReauthStatusRes.json()) as { error: { code: string } }).error.code).toBe(
      "REAUTH_REQUIRED"
    );

    const noReauthRecoveryRes = await fetch(
      `${server.baseUrl}/api/v1/admin/merchants/${merchId}/owner-recovery`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ newOwnerAccountPublicId: backup.publicId, reason: "未重验证恢复" }),
      }
    );
    expect(noReauthRecoveryRes.status).toBe(403);

    // 4. Admin 完成密码重验证后，缺少必填 reason 返回 400；完整理由成功并写入审计日志
    const reauthRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(reauthRes.status).toBe(200);

    const missingReasonRes = await fetch(`${server.baseUrl}/api/v1/admin/merchants/${merchId}/status`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ nextStatus: "suspended", reason: "a" }),
    });
    expect(missingReasonRes.status).toBe(400);

    const suspendOkRes = await fetch(`${server.baseUrl}/api/v1/admin/merchants/${merchId}/status`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ nextStatus: "suspended", reason: "V2-T17 后台切换经营态为 Suspended" }),
    });
    expect(suspendOkRes.status).toBe(200);

    const recoveryOkRes = await fetch(
      `${server.baseUrl}/api/v1/admin/merchants/${merchId}/owner-recovery`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          newOwnerAccountPublicId: backup.publicId,
          revokeLostOwnerAccountPublicId: owner.publicId,
          reason: "V2-T17 工单核验失联 Owner 恢复",
        }),
      }
    );
    expect(recoveryOkRes.status).toBe(200);

    // 防删空邮箱白名单保护：仅剩 1 条 example.com 时禁止删除 (409)
    const blockLastDomainDel = await fetch(
      `${server.baseUrl}/api/v1/admin/email-allowlist/example.com`,
      {
        method: "DELETE",
        headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "试图删空全部允许域" }),
      }
    );
    expect(blockLastDomainDel.status).toBe(409);

    // 5. 验证 /admin 8 大分组路由对 Admin 返回 200 并呈现对应治理工作台与审计日志
    const sectionAssertions: Array<[string, string[]]> = [
      ["overview", ["高敏管理员操作重验证", "高敏授权已激活", "管理功能分组导航"]],
      ["merchants", ["商家认证审核队列", "商家经营状态切换与失联所有者恢复"]],
      ["compliance", ["不可变法律政策版本发布", "地区准入与合规开关"]],
      ["settings", ["网站品牌资产与标识设置", "中央邮箱域名白名单"]],
      ["trade", ["交易异常举报联动治理与违规评价隐藏"]],
      ["audit", ["全站不可篡改治理审计日志"]],
    ];

    for (const [section, expectedTexts] of sectionAssertions) {
      const sectionRes = await fetch(`${server.baseUrl}/admin?section=${section}`, {
        headers: { Cookie: admin.cookie },
      });
      expect(sectionRes.status).toBe(200);
      const html = await sectionRes.text();
      for (const expected of expectedTexts) {
        expect(html).toContain(expected);
      }
    }

    const logsRes = await fetch(`${server.baseUrl}/api/v1/moderation/logs?targetType=merchant`, {
      headers: { Cookie: admin.cookie },
    });
    expect(logsRes.status).toBe(200);
    const logsText = await logsRes.text();
    expect(logsText).toContain("merchant_status_suspended");
    expect(logsText).toContain("merchant_owner_recovery");
  });
});
