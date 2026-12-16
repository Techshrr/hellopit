import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapEmailDomainAllowlist } from "@/modules/identity";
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

describe("V2-T15 真实 Next.js HTTP 交易异常举报、我的举报页与零内部笔记泄露测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_t15_${crypto.randomBytes(4).toString("hex")}`;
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
    const keys = await redis.keys("*10.55.*");
    if (keys.length > 0) await redis.del(...keys);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "t15-http",
        reason: "V2-T15 HTTP test",
        source: "test_setup",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t15-tab", name: "T15频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t15-tab", slug: "http-t15-trade", name: "T15交易", isTradeEnabled: true, sortOrder: 1 },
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

  async function registerVerified(prefix: string, ip: string, role: "member" | "admin" = "member", trustLevel = 0) {
    const username = `t15_${prefix}_${shortKey}`;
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
      `UPDATE accounts SET email_verified_at = now(), trust_level = $1, role = $2 WHERE public_id = $3`,
      [trustLevel, role, json.user.publicId]
    );
    return { username, cookie, publicId: json.user.publicId };
  }

  it("覆盖交易举报提交、非参与方 403、审核处置与 /api/v1/moderation/my-reports 严防泄露内部笔记", async () => {
    const seller = await registerVerified("s", "10.55.1.1", "member", 3);
    const buyer = await registerVerified("b", "10.55.1.2", "member", 1);
    const outsider = await registerVerified("o", "10.55.1.3", "member", 1);
    const admin = await registerVerified("a", "10.55.1.4", "admin", 4);

    // 卖方发布 Trade Topic
    const topicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: seller.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t15-trade",
        title: "HTTP T15 测试商品",
        bodyMarkdown: "正规可交易测试",
        trade: { tradeKind: "sell", priceAmount: "88.00", currency: "CNY", isNegotiable: false },
      }),
    });
    expect(topicRes.status).toBe(201);
    const topicData = (await topicRes.json()) as { topic: { publicId: string } };

    // 买方发起意向并由卖方接受建单
    const intentRes = await fetch(
      `${server.baseUrl}/api/v1/trade-topics/${topicData.topic.publicId}/intents`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ note: "测试下单" }),
      }
    );
    expect(intentRes.status).toBe(201);
    const intentData = (await intentRes.json()) as { intent: { publicId: string } };

    const acceptRes = await fetch(
      `${server.baseUrl}/api/v1/trade-intents/${intentData.intent.publicId}/accept`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );
    expect(acceptRes.status).toBe(200);
    const acceptData = (await acceptRes.json()) as { transaction: { publicId: string } };
    const txId = acceptData.transaction.publicId;

    // 1. 旁观者禁止提交交易异常举报 (403)
    const outsiderRes = await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/reports`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: outsider.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ category: "fraud", reason: "旁观者越权举报应当拒绝" }),
    });
    expect(outsiderRes.status).toBe(403);

    // 2. 买方正常提交交易异常举报
    const reportRes = await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/reports`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ category: "fraud", reason: "测试真实 HTTP 交易异常举报受理流程" }),
    });
    expect(reportRes.status).toBe(201);
    const reportJson = (await reportRes.json()) as {
      report: { publicId: string; status: string; transactionStatus: string };
    };
    expect(reportJson.report.status).toBe("pending");
    expect(reportJson.report.transactionStatus).toBe("InProgress");
    const reportId = reportJson.report.publicId;

    // 3. Admin 处理举报并记录绝密内部笔记 INTERNAL_SECRET_HTTP_4455
    const secretStaffNote = "INTERNAL_SECRET_HTTP_4455_ONLY_STAFF";
    const resolveRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/reports/${reportId}`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          resolutionStatus: "resolved",
          note: secretStaffNote,
          publicSummary: "已依据社区规范完成交易异常核查。",
        }),
      }
    );
    expect(resolveRes.status).toBe(200);

    // 4. 买方访问 GET /api/v1/moderation/my-reports（no-store，且零泄露内部笔记）
    const myReportsRes = await fetch(`${server.baseUrl}/api/v1/moderation/my-reports`, {
      headers: { Cookie: buyer.cookie },
    });
    expect(myReportsRes.status).toBe(200);
    expect(myReportsRes.headers.get("cache-control")).toContain("no-store");
    const myReportsText = await myReportsRes.text();
    expect(myReportsText).toContain(reportId);
    expect(myReportsText).toContain("已依据社区规范完成交易异常核查。");
    expect(myReportsText).not.toContain(secretStaffNote);
    expect(myReportsText).not.toContain("resolutionNote");

    // 5. SSR 页面 /moderation/my-reports 正常渲染且零泄露内部笔记
    const myReportsPage = await fetch(`${server.baseUrl}/moderation/my-reports`, {
      headers: { Cookie: buyer.cookie },
    });
    expect(myReportsPage.status).toBe(200);
    const html = await myReportsPage.text();
    expect(html).toContain(reportId);
    expect(html).not.toContain(secretStaffNote);

    // 6. 普通用户无权调用联动治理接口，Admin 调用后交易状态仍保留
    const memberGovRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/transactions/${txId}/governance`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "freeze_topic_dispute", reason: "普通成员越权调用" }),
      }
    );
    expect(memberGovRes.status).toBe(403);

    const adminGovRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/transactions/${txId}/governance`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "freeze_topic_dispute", reason: "触发公开风险警示但不改交易态" }),
      }
    );
    expect(adminGovRes.status).toBe(200);
    const adminGovData = (await adminGovRes.json()) as {
      ok: boolean;
      transactionStatusPreserved: string;
    };
    expect(adminGovData.ok).toBe(true);
    expect(adminGovData.transactionStatusPreserved).toBe("InProgress");
  });
});
