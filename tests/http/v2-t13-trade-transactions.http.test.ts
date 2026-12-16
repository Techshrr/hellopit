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

describe("V2-T13 真实 Next.js HTTP Trade Transaction 五态流转、防同人双签、禁用直跳取消与 SSR 工作台测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_t13_${crypto.randomBytes(4).toString("hex")}`;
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
    const keys = [
      ...(await redis.keys("*10.53.*")),
      ...(await redis.keys("marketplace:intent:*")),
    ];
    if (keys.length > 0) await redis.del(...keys);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "t13-http",
        reason: "V2-T13 HTTP test",
        source: "test_setup",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t13-tab", name: "T13频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t13-tab", slug: "http-t13-trade", name: "T13交易", isTradeEnabled: true, sortOrder: 1 },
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
    const username = `t13_${prefix}_${shortKey}`;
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
    return { cookie, publicId: json.user.publicId, email, username };
  }

  it("覆盖 HTTP 声明->禁直跳取消 409->退回->同方确认 403->对方确认 Completed->单方取消与 /transactions/[publicId] SSR", async () => {
    const seller = await registerVerified("s", "10.53.0.1", 3);
    const buyer = await registerVerified("b", "10.53.0.2", 0);
    const buyer2 = await registerVerified("b2", "10.53.0.3", 0);
    const outsider = await registerVerified("out", "10.53.0.4", 0);

    const topicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "http-t13-trade",
        title: `[HTTP-T13-${shortKey}] 二手显卡`,
        bodyMarkdown: "成色极新",
        trade: { tradeKind: "sell", priceAmount: "3500", currency: "CNY" },
      }),
    });
    expect(topicRes.status).toBe(201);
    const topic = ((await topicRes.json()) as { topic: { publicId: string } }).topic;

    // 建单 1
    const i1Res = await fetch(`${server.baseUrl}/api/v1/trade-topics/${topic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "买1" }),
    });
    expect(i1Res.status).toBe(201);
    const intent1 = ((await i1Res.json()) as { intent: { publicId: string } }).intent;

    const a1Res = await fetch(`${server.baseUrl}/api/v1/trade-intents/${intent1.publicId}/accept`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(a1Res.status).toBe(200);
    const tx1 = ((await a1Res.json()) as { transaction: { publicId: string } }).transaction;

    // 无关人员禁止查看单笔交易
    const outRes = await fetch(`${server.baseUrl}/api/v1/transactions/${tx1.publicId}`, {
      headers: { Cookie: outsider.cookie },
    });
    expect(outRes.status).toBe(403);

    // 卖家发起完成声明
    const claimRes = await fetch(
      `${server.baseUrl}/api/v1/transactions/${tx1.publicId}/completion-claims`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ note: "已顺丰寄出" }),
      }
    );
    expect(claimRes.status).toBe(201);
    const claimJson = (await claimRes.json()) as {
      transaction: { status: string; activePendingClaim: { publicId: string } };
    };
    expect(claimJson.transaction.status).toBe("CompletionPending");
    const claimPublicId = claimJson.transaction.activePendingClaim.publicId;

    // CompletionPending 禁止直接取消
    const badCancel = await fetch(`${server.baseUrl}/api/v1/transactions/${tx1.publicId}/cancel`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "企图直接取消" }),
    });
    expect(badCancel.status).toBe(409);

    // 卖家自己不可确认自己的完成声明
    const selfConfirm = await fetch(
      `${server.baseUrl}/api/v1/transactions/${tx1.publicId}/completion-claims/${claimPublicId}/confirm`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );
    expect(selfConfirm.status).toBe(403);

    // 买家退回再重提并确认 Completed
    const rejectRes = await fetch(
      `${server.baseUrl}/api/v1/transactions/${tx1.publicId}/completion-claims/${claimPublicId}/reject`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "配件线少了一根" }),
      }
    );
    expect(rejectRes.status).toBe(200);

    const claim2Res = await fetch(
      `${server.baseUrl}/api/v1/transactions/${tx1.publicId}/completion-claims`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ note: "补齐重提" }),
      }
    );
    expect(claim2Res.status).toBe(201);
    const claim2PublicId = ((await claim2Res.json()) as {
      transaction: { activePendingClaim: { publicId: string } };
    }).transaction.activePendingClaim.publicId;

    const confirmRes = await fetch(
      `${server.baseUrl}/api/v1/transactions/${tx1.publicId}/completion-claims/${claim2PublicId}/confirm`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );
    expect(confirmRes.status).toBe(200);
    const completedTx = ((await confirmRes.json()) as { transaction: { status: string } }).transaction;
    expect(completedTx.status).toBe("Completed");

    // 建单 2 -> InProgress 单方取消 + /transactions/[publicId] SSR
    const i2Res = await fetch(`${server.baseUrl}/api/v1/trade-topics/${topic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer2.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "买2" }),
    });
    const intent2 = ((await i2Res.json()) as { intent: { publicId: string } }).intent;
    const a2Res = await fetch(`${server.baseUrl}/api/v1/trade-intents/${intent2.publicId}/accept`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmMultiTransaction: true }),
    });
    expect(a2Res.status).toBe(200);
    const tx2 = ((await a2Res.json()) as { transaction: { publicId: string } }).transaction;

    const cancel2Res = await fetch(`${server.baseUrl}/api/v1/transactions/${tx2.publicId}/cancel`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer2.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "买家行程变更单方取消" }),
    });
    expect(cancel2Res.status).toBe(200);

    const ssrRes = await fetch(`${server.baseUrl}/transactions/${tx2.publicId}`, {
      headers: { Cookie: seller.cookie },
    });
    expect(ssrRes.status).toBe(200);
    const html = await ssrRes.text();
    expect(html).toContain("已由买方终止记录");
    expect(html).toContain("不提供资金托管、交易担保或赔付");
  });
});
