import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedTaxonomy } from "@/modules/taxonomy";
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

describe("V2-T04 真实 Next.js HTTP 法律文档公开读取、409 重大修订拦截与放行边界测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  let adminCookie = "";
  let majorPosted = false;

  async function cleanup() {
    await pool.query(
      "DELETE FROM legal_acceptances WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t04l_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM consent_records WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t04l_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP-T04L]%'");
    await pool.query("DELETE FROM nodes WHERE slug = 'http-t04l-node'");
    await pool.query("DELETE FROM tabs WHERE slug = 'http-t04l-tab'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t04l_%'");
    const keys = [
      ...(await redis.keys("*10.42.*")),
      ...(await redis.keys("cooldown:auth:*")),
      ...(await redis.keys("rl:auth:*")),
    ];
    if (keys.length > 0) await redis.del(...keys);
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t04l-tab", name: "T04L频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "http-t04l-tab", slug: "http-t04l-node", name: "T04L节点", sortOrder: 1 }],
    });
    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    // 不可变库不删除已发布版本；若本用例发了 Major Revision，则以非重大后续版本结案以免阻塞后续测试
    if (majorPosted && adminCookie && server) {
      await fetch(`${server.baseUrl}/api/v1/admin/legal/documents`, {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: adminCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          slug: "terms-of-service",
          version: `0.1.1-reset-${Date.now()}`,
          locale: "zh-CN",
          title: "服务条款（测试后基线恢复版）",
          summary: "恢复为非强制重大修订状态",
          bodyMarkdown: "# 服务条款\n\n工程基线恢复版本。",
          isMajorRevision: false,
          effectiveAt: new Date(Date.now() + 1).toISOString(),
          reason: "Restore baseline non-major version after V2-T04 HTTP test",
        }),
      }).catch(() => undefined);
    }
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

  it("匿名可浏览 /legal 与 8 份文档；重大修订发布后发帖返回 409 但放行查看/偏好/登出/签署；签署后立刻解锁", async () => {
    // 1. 公开页面与接口
    const pageRes = await fetch(`${server.baseUrl}/legal`);
    expect(pageRes.status).toBe(200);
    expect(await pageRes.text()).toContain("服务条款");

    const apiListRes = await fetch(`${server.baseUrl}/api/v1/legal/documents`);
    expect(apiListRes.status).toBe(200);
    const apiListJson = (await apiListRes.json()) as { documents: Array<{ slug: string }> };
    expect(apiListJson.documents).toHaveLength(8);

    // 2. 准备 Admin 与普通会员
    const adm = await registerVerified("http_t04l_adm", "http_t04l_adm@example.com", "10.42.0.1");
    adminCookie = adm.cookie;
    await pool.query(`UPDATE accounts SET role = 'admin' WHERE public_id = $1`, [adm.publicId]);

    const member = await registerVerified("http_t04l_mem", "http_t04l_mem@example.com", "10.42.0.2");

    // 3. Admin 发布 Major Revision 服务条款
    const majorVer = `2.0.0-t04-${Date.now()}`;
    const pubRes = await fetch(`${server.baseUrl}/api/v1/admin/legal/documents`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        slug: "terms-of-service",
        version: majorVer,
        locale: "zh-CN",
        title: "HelloPit 服务条款 2.0",
        summary: "重大合规修订",
        bodyMarkdown: "# 服务条款 2.0\n必须重新同意方可执行写操作。",
        isMajorRevision: true,
        reason: "V2-T04 HTTP major revision gate test",
      }),
    });
    expect(pubRes.status).toBe(201);
    majorPosted = true;

    // 4. 未重签会员：发帖受阻返回 409 LEGAL_ACCEPTANCE_REQUIRED
    const blockedTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t04l-node",
        title: "[HTTP-T04L] Blocked until reaccept",
        bodyMarkdown: "should be blocked 409",
      }),
    });
    expect(blockedTopicRes.status).toBe(409);
    const blockedBody = (await blockedTopicRes.json()) as {
      error: { code: string; details?: { pendingDocuments?: Array<{ version: string }> } };
    };
    expect(blockedBody.error.code).toBe("LEGAL_ACCEPTANCE_REQUIRED");
    expect(blockedBody.error.details?.pendingDocuments?.some((d) => d.version === majorVer)).toBe(
      true
    );

    // 5. 必须始终放行清单：公开读帖、查看自身信息、更新邮件偏好、查看法律文档详情全部保持正常通畅
    expect((await fetch(`${server.baseUrl}/api/v1/topics`)).status).toBe(200);
    expect(
      (await fetch(`${server.baseUrl}/api/v1/auth/me`, { headers: { Cookie: member.cookie } }))
        .status
    ).toBe(200);
    expect(
      (
        await fetch(`${server.baseUrl}/api/v1/notifications/email/preferences`, {
          method: "PUT",
          headers: {
            Origin: server.baseUrl,
            Cookie: member.cookie,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ productUpdatesEnabled: true }),
        })
      ).status
    ).toBe(200);
    expect((await fetch(`${server.baseUrl}/legal/terms-of-service`)).status).toBe(200);

    // 6. 签署 Major Revision 后立即解除拦截，允许发帖
    const acceptRes = await fetch(`${server.baseUrl}/api/v1/legal/acceptances`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        actionContext: "major_reacceptance",
        items: [{ slug: "terms-of-service", version: majorVer, locale: "zh-CN" }],
      }),
    });
    expect(acceptRes.status).toBe(201);

    const allowedTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t04l-node",
        title: "[HTTP-T04L] Allowed after acceptance",
        bodyMarkdown: "now allowed 201",
      }),
    });
    expect(allowedTopicRes.status).toBe(201);
  });
});
