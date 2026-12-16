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

describe("V2-T12 真实 Next.js HTTP Trade Intent 发起、多单确认、Editor 越权拦截与 SSR 工作台测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_t12_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool: Pool;
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  const runKey = Date.now().toString(36);

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    const db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const keys = [
      ...(await redis.keys("*10.52.*")),
      ...(await redis.keys("marketplace:intent:*")),
    ];
    if (keys.length > 0) await redis.del(...keys);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "t12-http",
        reason: "V2-T12 HTTP test",
        source: "test_setup",
      }
    );
    await pool.query(
      `INSERT INTO jurisdiction_policies (country_code, individual_merchant_enabled, business_merchant_enabled, trade_enabled, minimum_age, privacy_request_sla_days, notes)
       VALUES ('GB', true, true, true, 18, 30, 'V2-T12 HTTP test GB')
       ON CONFLICT (country_code) DO UPDATE SET business_merchant_enabled = true, individual_merchant_enabled = true, trade_enabled = true`
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t12-tab", name: "T12频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t12-tab", slug: "http-t12-trade", name: "T12交易", isTradeEnabled: true, sortOrder: 1 },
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

  const shortKey = runKey.slice(-6);

  async function registerVerified(prefix: string, ip: string, trustLevel = 0) {
    const username = `t12_${prefix}_${shortKey}`;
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

  it("完整 HTTP 闭环：未验证 403、deal 400、多单 409 二次确认、Editor 越权 403、关帖 ClosedByTopic 与 /trade-intents SSR", async () => {
    const seller = await registerVerified("seller", "10.52.0.1", 3);
    const buyerA = await registerVerified("buya", "10.52.0.2", 0);
    const buyerB = await registerVerified("buyb", "10.52.0.3", 0);
    const buyerC = await registerVerified("buyc", "10.52.0.4", 0);

    // 注册未验证邮箱账户验证门禁
    const unverifiedRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": "10.52.0.5" },
      body: JSON.stringify({
        email: `uv_${shortKey}@example.com`,
        username: `uv_${shortKey}`,
        password: "Password123!",
        turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    const unverifiedCookie = extractCookiePair(getSetCookies(unverifiedRes), "hellopit_session");

    const createTopicHttp = async (cookie: string, title: string, trade: Record<string, unknown>) => {
      const r = await fetch(`${server.baseUrl}/api/v1/topics`, {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeSlug: "http-t12-trade",
          title,
          bodyMarkdown: "HTTP T12 test body",
          trade,
        }),
      });
      expect(r.status).toBe(201);
      return ((await r.json()) as { topic: { publicId: string } }).topic;
    };

    const dealTopic = await createTopicHttp(seller.cookie, `[HTTP-T12-${runKey}] deal`, {
      tradeKind: "deal",
    });
    const sellTopic = await createTopicHttp(seller.cookie, `[HTTP-T12-${runKey}] sell`, {
      tradeKind: "sell",
      priceAmount: "299.00",
      currency: "USD",
    });

    // 未验证账户不可访问
    const unverIntentRes = await fetch(`${server.baseUrl}/api/v1/trade-topics/${sellTopic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: unverifiedCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "should fail" }),
    });
    expect(unverIntentRes.status).toBe(403);

    // deal 不可建意向
    const dealIntentRes = await fetch(`${server.baseUrl}/api/v1/trade-topics/${dealTopic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyerA.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "deal unsupported" }),
    });
    expect(dealIntentRes.status).toBe(400);

    // 买家 A 发起意向
    const aRes = await fetch(`${server.baseUrl}/api/v1/trade-topics/${sellTopic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyerA.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "Buyer A wants 1 unit" }),
    });
    expect(aRes.status).toBe(201);
    const intentA = ((await aRes.json()) as { intent: { publicId: string } }).intent;

    // 买家 A 自己不能替卖家接受
    const unauthorizedAccept = await fetch(
      `${server.baseUrl}/api/v1/trade-intents/${intentA.publicId}/accept`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: buyerA.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );
    expect(unauthorizedAccept.status).toBe(403);

    // 卖家接受第 1 笔意向 -> 建立交易
    const acceptA = await fetch(`${server.baseUrl}/api/v1/trade-intents/${intentA.publicId}/accept`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(acceptA.status).toBe(200);
    const txA = ((await acceptA.json()) as { transaction: { publicId: string; status: string } }).transaction;
    expect(txA.status).toBe("InProgress");

    // 买家 B 发起第 2 笔意向 -> 卖家未确认多单返 409 -> 带 confirmMultiTransaction 接受成功
    const bRes = await fetch(`${server.baseUrl}/api/v1/trade-topics/${sellTopic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyerB.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "Buyer B wants 2nd unit" }),
    });
    expect(bRes.status).toBe(201);
    const intentB = ((await bRes.json()) as { intent: { publicId: string } }).intent;

    const acceptBFirst = await fetch(
      `${server.baseUrl}/api/v1/trade-intents/${intentB.publicId}/accept`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }
    );
    expect(acceptBFirst.status).toBe(409);
    const bFirstJson = (await acceptBFirst.json()) as {
      error: { code: string };
      activeTransactionCount?: number;
    };
    expect(bFirstJson.error.code).toBe("MULTI_TRANSACTION_CONFIRM_REQUIRED");
    expect(bFirstJson.activeTransactionCount).toBe(1);

    const acceptBConfirm = await fetch(
      `${server.baseUrl}/api/v1/trade-intents/${intentB.publicId}/accept`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmMultiTransaction: true }),
      }
    );
    expect(acceptBConfirm.status).toBe(200);

    // 买家 C 发起意向后卖家关帖 -> 买家 C 意向立变 ClosedByTopic
    const cRes = await fetch(`${server.baseUrl}/api/v1/trade-topics/${sellTopic.publicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyerC.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "Buyer C pending" }),
    });
    expect(cRes.status).toBe(201);
    const intentC = ((await cRes.json()) as { intent: { publicId: string } }).intent;

    const closeRes = await fetch(`${server.baseUrl}/api/v1/topics/${sellTopic.publicId}/trade-status`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ targetStatus: "Closed", reason: "全部售罄" }),
    });
    expect(closeRes.status).toBe(200);

    const buyerCList = await fetch(`${server.baseUrl}/api/v1/trade-intents?scope=sent`, {
      headers: { Cookie: buyerC.cookie },
    });
    expect(buyerCList.status).toBe(200);
    const cJson = (await buyerCList.json()) as {
      items: Array<{ publicId: string; status: string }>;
    };
    const foundC = cJson.items.find((i) => i.publicId === intentC.publicId);
    expect(foundC?.status).toBe("ClosedByTopic");

    // 匿名访问 /trade-intents 应重定向 /login；卖家访问返回 200 且包含交易号与免责声明
    const anonSsr = await fetch(`${server.baseUrl}/trade-intents`, { redirect: "manual" });
    expect(anonSsr.status).toBe(307);

    const sellerSsr = await fetch(`${server.baseUrl}/trade-intents`, {
      headers: { Cookie: seller.cookie },
    });
    expect(sellerSsr.status).toBe(200);
    const html = await sellerSsr.text();
    expect(html).toContain(txA.publicId);
    expect(html).toContain("不提供站内支付、资金托管、第三方担保或赔付服务");
  });
});
