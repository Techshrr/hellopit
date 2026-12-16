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

describe("V2-T11 真实 Next.js HTTP 商家公开主页 SSR、搜索发现与 TL0 双轨发帖接管测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  const runSlug = `t11-shop-${Date.now().toString(36)}`;

  async function cleanup() {
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP-T11]%'");
    await pool.query("DELETE FROM nodes WHERE slug = 'http-t11-trade'");
    await pool.query("DELETE FROM tabs WHERE slug = 'http-t11-tab'");
    await pool.query("DELETE FROM jurisdiction_policies WHERE country_code = 'GB'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t11_%'");
    const keys = [
      ...(await redis.keys("*10.51.*")),
      ...(await redis.keys("discussion:merchant*")),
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
       VALUES ('GB', true, true, true, 18, 30, 'V2-T11 HTTP test GB')
       ON CONFLICT (country_code) DO UPDATE SET business_merchant_enabled = true, individual_merchant_enabled = true, trade_enabled = true`
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t11-tab", name: "T11频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "http-t11-tab", slug: "http-t11-trade", name: "T11交易", isTradeEnabled: true, sortOrder: 1 },
      ],
    });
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

  it("匿名可访问商家公开主页且零泄露 legalName，TL0 认证商家发 Trade Topic 含外链成功且 /api/v1/search 命中商家", async () => {
    const owner = await registerVerified("http_t11_own", "http_t11_own@example.com", "10.51.0.1");
    const adm = await registerVerified("http_t11_adm", "http_t11_adm@example.com", "10.51.0.2");
    await pool.query("UPDATE accounts SET role = 'admin' WHERE public_id = $1", [adm.publicId]);

    await fetch(`${server.baseUrl}/api/v1/auth/preferences`, {
      method: "PATCH",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ residenceCountryCode: "GB" }),
    });

    const createMerch = await fetch(`${server.baseUrl}/api/v1/merchants`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        merchantType: "business",
        displayName: "伦敦极速主机",
        slug: runSlug,
        registrationCountryCode: "GB",
        legalName: "SECRET_LONDON_HOLDING_LTD",
      }),
    });
    expect(createMerch.status).toBe(201);
    const { merchant } = (await createMerch.json()) as {
      merchant: { publicId: string; slug: string };
    };

    const subRes = await fetch(
      `${server.baseUrl}/api/v1/merchants/${merchant.publicId}/applications/submit`,
      { method: "POST", headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" }, body: JSON.stringify({}) }
    );
    const { application } = (await subRes.json()) as { application: { publicId: string } };

    const decRes = await fetch(
      `${server.baseUrl}/api/v1/admin/merchant-applications/${application.publicId}/decision`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: adm.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "verified", notes: "HTTP T11 核验通过" }),
      }
    );
    expect(decRes.status).toBe(200);

    // 1. TL0 账号代表 Verified Merchant 发布 Trade Topic（含外链）
    const postRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "http-t11-trade",
        partyType: "merchant",
        merchantPublicId: merchant.publicId,
        title: "[HTTP-T11] 伦敦低延迟专线售卖",
        bodyMarkdown: "测试节点信息 https://status.example.com/gb",
        trade: { tradeKind: "sell", priceAmount: "15.50", currency: "EUR" },
      }),
    });
    expect(postRes.status).toBe(201);
    const { topic } = (await postRes.json()) as { topic: { publicId: string; authorPartyType: string } };
    expect(topic.authorPartyType).toBe("merchant");

    // 2. 匿名访问 SSR 公开商家主页与 API：零泄露 legalName，展示名下交易贴
    const ssrRes = await fetch(`${server.baseUrl}/merchants/${runSlug}`);
    expect(ssrRes.status).toBe(200);
    const ssrHtml = await ssrRes.text();
    expect(ssrHtml).toContain("伦敦极速主机");
    expect(ssrHtml).toContain("[HTTP-T11] 伦敦低延迟专线售卖");
    expect(ssrHtml).not.toContain("SECRET_LONDON_HOLDING_LTD");

    const topicsApi = await fetch(`${server.baseUrl}/api/v1/merchants/${merchant.publicId}/topics`);
    expect(topicsApi.status).toBe(200);
    const topicsJson = (await topicsApi.json()) as { items: Array<{ publicId: string }> };
    expect(topicsJson.items.some((t) => t.publicId === topic.publicId)).toBe(true);

    // 3. 站内公开搜索包含已核验商家且零泄露 legalName
    const searchRes = await fetch(
      `${server.baseUrl}/api/v1/search?q=${encodeURIComponent("伦敦极速")}`
    );
    expect(searchRes.status).toBe(200);
    const searchText = await searchRes.text();
    expect(searchText).toContain("伦敦极速主机");
    expect(searchText).not.toContain("SECRET_LONDON_HOLDING_LTD");
  });
});
