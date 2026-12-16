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

describe("V2-T16 真实 Next.js HTTP 双盲评价、1 次公开回复、商家主页声誉与治理隐藏测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_t16_${crypto.randomBytes(4).toString("hex")}`;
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
    const keys = await redis.keys("*10.56.*");
    if (keys.length > 0) await redis.del(...keys);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "t16-http",
        reason: "V2-T16 HTTP test",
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
        notes: "V2-T16 HTTP JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t16-tab", name: "T16频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t16-tab", slug: "http-t16-trade", name: "T16交易", isTradeEnabled: true, sortOrder: 1 },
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
    const username = `t16_${prefix}_${shortKey}`;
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
      `UPDATE accounts SET email_verified_at = now(), residence_country_code = 'JP', trust_level = $1, role = $2 WHERE public_id = $3`,
      [trustLevel, role, json.user.publicId]
    );
    return { username, cookie, publicId: json.user.publicId };
  }

  it("覆盖 Completed 双盲互评、盲态零泄露、商家公开声誉聚合与免责展示、1次回复与治理隐藏", async () => {
    const seller = await registerVerified("s", "10.56.1.1", "member", 0);
    const buyer = await registerVerified("b", "10.56.1.2", "member", 0);
    const admin = await registerVerified("a", "10.56.1.3", "admin", 4);

    // 创建并核验企业商家
    const merchSlug = `t16-shop-${shortKey}`;
    const merchDraftRes = await fetch(`${server.baseUrl}/api/v1/merchants`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        merchantType: "business",
        slug: merchSlug,
        displayName: "T16 测试商家",
        registrationCountryCode: "JP",
        operatingCountryCode: "JP",
        legalName: "T16 LLC",
      }),
    });
    expect(merchDraftRes.status).toBe(201);
    const merchPublicId = ((await merchDraftRes.json()) as { merchant: { publicId: string } }).merchant.publicId;

    const subAppRes = await fetch(`${server.baseUrl}/api/v1/merchants/${merchPublicId}/applications/submit`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(subAppRes.status).toBe(201);
    const appPublicId = ((await subAppRes.json()) as { application: { publicId: string } }).application.publicId;

    const approveRes = await fetch(`${server.baseUrl}/api/v1/admin/merchant-applications/${appPublicId}/decision`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "verified", notes: "ok" }),
    });
    expect(approveRes.status).toBe(200);

    // 商家 TL0 双轨发帖 + 买方下单并双方确认 Completed
    const topicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "http-t16-trade",
        title: "HTTP T16 评价标的",
        bodyMarkdown: "测试双盲评价流程",
        partyType: "merchant",
        merchantPublicId: merchPublicId,
        trade: { tradeKind: "sell", priceAmount: "199", currency: "CNY" },
      }),
    });
    expect(topicRes.status).toBe(201);
    const topicPublicId = ((await topicRes.json()) as { topic: { publicId: string } }).topic.publicId;

    const intentRes = await fetch(`${server.baseUrl}/api/v1/trade-topics/${topicPublicId}/intents`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "意向" }),
    });
    const intentPublicId = ((await intentRes.json()) as { intent: { publicId: string } }).intent.publicId;

    const acceptRes = await fetch(`${server.baseUrl}/api/v1/trade-intents/${intentPublicId}/accept`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const txId = ((await acceptRes.json()) as { transaction: { publicId: string } }).transaction.publicId;

    // 未完成禁止评价 (409)
    const earlyRevRes = await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/reviews`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ sentiment: "positive", comment: "未完成" }),
    });
    expect(earlyRevRes.status).toBe(409);

    // 完成交易
    const claimRes = await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/completion-claims`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ note: "完成" }),
    });
    const claimId = ((await claimRes.json()) as { transaction: { activePendingClaim: { publicId: string } } })
      .transaction.activePendingClaim.publicId;

    await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/completion-claims/${claimId}/confirm`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    // 1. 买方提交评价 -> 双盲隐藏期间卖方 & 公开商家主页完全看不见评价内容
    const buyerRevRes = await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/reviews`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: buyer.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ sentiment: "positive", comment: "BLIND_SECRET_BUYER_COMMENT_88" }),
    });
    expect(buyerRevRes.status).toBe(201);

    const sellerPollRes = await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/reviews`, {
      headers: { Cookie: seller.cookie },
    });
    const sellerPollText = await sellerPollRes.text();
    expect(sellerPollText).not.toContain("BLIND_SECRET_BUYER_COMMENT_88");

    const publicMerchWhileBlind = await fetch(`${server.baseUrl}/api/v1/merchants/${merchSlug}`);
    expect(await publicMerchWhileBlind.text()).not.toContain("BLIND_SECRET_BUYER_COMMENT_88");

    // 2. 卖方提交评价 -> 双方同步公开！
    const sellerRevRes = await fetch(`${server.baseUrl}/api/v1/transactions/${txId}/reviews`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ sentiment: "positive", comment: "交易顺利" }),
    });
    expect(sellerRevRes.status).toBe(201);
    const sellerRevJson = (await sellerRevRes.json()) as {
      reviews: { counterpartyReview: { publicId: string; visibilityStatus: string; canReply: boolean } | null };
    };
    const buyerRevId = sellerRevJson.reviews.counterpartyReview!.publicId;
    expect(sellerRevJson.reviews.counterpartyReview!.visibilityStatus).toBe("published");
    expect(sellerRevJson.reviews.counterpartyReview!.canReply).toBe(true);

    // 3. 商家追加 1 次回复成功，第 2 次 409
    const reply1Res = await fetch(`${server.baseUrl}/api/v1/trade-reviews/${buyerRevId}/reply`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ replyBody: "感谢支持，欢迎再次合作" }),
    });
    expect(reply1Res.status).toBe(200);

    const reply2Res = await fetch(`${server.baseUrl}/api/v1/trade-reviews/${buyerRevId}/reply`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: seller.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ replyBody: "二次回复应当拦截" }),
    });
    expect(reply2Res.status).toBe(409);

    // 4. 公开商家主页与 API 展示 Merchant Reputation + 免责声明 + 评价与回复
    const merchPageRes = await fetch(`${server.baseUrl}/merchants/${merchSlug}`);
    expect(merchPageRes.status).toBe(200);
    const merchPageHtml = await merchPageRes.text();
    expect(merchPageHtml).toContain("商家信誉与社区信任等级");
    expect(merchPageHtml).toContain("100.00%");
    expect(merchPageHtml).toContain("BLIND_SECRET_BUYER_COMMENT_88");
    expect(merchPageHtml).toContain("感谢支持，欢迎再次合作");
    expect(merchPageHtml).toContain("个人体验");

    // 5. 治理隐藏评价后，公开商家 API 与主页立即不展示且统计归 0
    const hideRes = await fetch(`${server.baseUrl}/api/v1/moderation/reviews/${buyerRevId}/hide`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "测试治理隐藏合规清理" }),
    });
    expect(hideRes.status).toBe(200);

    const merchAfterHideRes = await fetch(`${server.baseUrl}/api/v1/merchants/${merchSlug}`);
    const merchAfterHideJson = (await merchAfterHideRes.json()) as {
      merchant: { reputationSummary: { totalPublishedCount: number }; recentReviews: unknown[] };
    };
    expect(merchAfterHideJson.merchant.reputationSummary.totalPublishedCount).toBe(0);
    expect(merchAfterHideJson.merchant.recentReviews).toHaveLength(0);
  });
});
