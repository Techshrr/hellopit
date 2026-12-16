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

describe("V2-T14 真实 Next.js HTTP 受控联系方式披露/撤回/终态隐藏、进度追加与零公共缓存测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_t14_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool: Pool;
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  const shortKey = Date.now().toString(36).slice(-6);

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    const db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const keys = await redis.keys("*10.54.*");
    if (keys.length > 0) await redis.del(...keys);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "t14-http",
        reason: "V2-T14 HTTP test",
        source: "test_setup",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t14-tab", name: "T14频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t14-tab", slug: "http-t14-trade", name: "T14交易", isTradeEnabled: true, sortOrder: 1 },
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

  async function registerVerified(prefix: string, ip: string, trustLevel = 0) {
    const username = `t14_${prefix}_${shortKey}`;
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
    await pool.query("UPDATE accounts SET email_verified_at = now(), trust_level = $1 WHERE public_id = $2", [
      trustLevel,
      json.user.publicId,
    ]);
    return { cookie, publicId: json.user.publicId };
  }

  it("覆盖 HTTP 披露->撤回->Progress->终态自动隐藏联系方式明文与 Cache-Control: no-store", async () => {
    const seller = await registerVerified("s", "10.54.0.1", 3);
    const buyer = await registerVerified("b", "10.54.0.2", 0);
    const outsider = await registerVerified("out", "10.54.0.3", 0);

    const tRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "http-t14-trade",
        title: `[HTTP-T14-${shortKey}] VPS 转让`,
        bodyMarkdown: "正规可过户",
        trade: { tradeKind: "sell", priceAmount: "150", currency: "USD" },
      }),
    });
    expect(tRes.status).toBe(201);
    const topic = ((await tRes.json()) as { topic: { publicId: string } }).topic;

    const iRes = await fetch(`${server.baseUrl}/api/v1/trade-topics/${topic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "有意接手" }),
    });
    const intent = ((await iRes.json()) as { intent: { publicId: string } }).intent;

    const aRes = await fetch(`${server.baseUrl}/api/v1/trade-intents/${intent.publicId}/accept`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const tx = ((await aRes.json()) as { transaction: { publicId: string } }).transaction;

    // 披露两条联系方式 + 追加进度
    const c1Res = await fetch(`${server.baseUrl}/api/v1/transactions/${tx.publicId}/contacts`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ channelType: "telegram", contactValue: "@HTTP_SECRET_TG_1" }),
    });
    expect(c1Res.status).toBe(201);
    expect(c1Res.headers.get("cache-control")).toContain("no-store");
    const c1Id = ((await c1Res.json()) as {
      transaction: { contactDisclosures: Array<{ publicId: string }> };
    }).transaction.contactDisclosures[0]!.publicId;

    const c2Res = await fetch(`${server.baseUrl}/api/v1/transactions/${tx.publicId}/contacts`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ channelType: "email", contactValue: "secret-tx@example.com" }),
    });
    expect(c2Res.status).toBe(201);

    // 撤回第 1 条
    const revokeRes = await fetch(
      `${server.baseUrl}/api/v1/transactions/${tx.publicId}/contacts/${c1Id}/revoke`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );
    expect(revokeRes.status).toBe(200);

    // 买家追加进度
    const pRes = await fetch(`${server.baseUrl}/api/v1/transactions/${tx.publicId}/progress`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ body: "已收到并核验转移码" }),
    });
    expect(pRes.status).toBe(201);

    // 无关人员尝试披露/读取返回 403
    const outContact = await fetch(`${server.baseUrl}/api/v1/transactions/${tx.publicId}/contacts`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: outsider.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ channelType: "phone", contactValue: "13800000000" }),
    });
    expect(outContact.status).toBe(403);

    // InProgress 期间第 2 条明文对买家可见，第 1 条已撤回不可见
    const activeDetailRes = await fetch(`${server.baseUrl}/api/v1/transactions/${tx.publicId}`, {
      headers: { Cookie: buyer.cookie },
    });
    expect(activeDetailRes.status).toBe(200);
    expect(activeDetailRes.headers.get("cache-control")).toContain("no-store");
    const activeText = await activeDetailRes.text();
    expect(activeText).toContain("secret-tx@example.com");
    expect(activeText).not.toContain("@HTTP_SECRET_TG_1");
    expect(activeText).toContain("已收到并核验转移码");

    // 双方确认进入 Completed -> 第 2 条联系方式明文也自动强制隐藏！
    const claimRes = await fetch(`${server.baseUrl}/api/v1/transactions/${tx.publicId}/completion-claims`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const claimId = ((await claimRes.json()) as {
      transaction: { activePendingClaim: { publicId: string } };
    }).transaction.activePendingClaim.publicId;
    await fetch(
      `${server.baseUrl}/api/v1/transactions/${tx.publicId}/completion-claims/${claimId}/confirm`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );

    const terminalApi = await fetch(`${server.baseUrl}/api/v1/transactions/${tx.publicId}`, {
      headers: { Cookie: buyer.cookie },
    });
    const terminalApiText = await terminalApi.text();
    expect(terminalApiText).not.toContain("secret-tx@example.com");
    expect(terminalApiText).not.toContain("@HTTP_SECRET_TG_1");

    const terminalSsr = await fetch(`${server.baseUrl}/transactions/${tx.publicId}`, {
      headers: { Cookie: buyer.cookie },
    });
    expect(terminalSsr.status).toBe(200);
    const terminalHtml = await terminalSsr.text();
    expect(terminalHtml).not.toContain("secret-tx@example.com");
    expect(terminalHtml).toContain("交易结束后已自动隐藏联系方式");
  });
});
