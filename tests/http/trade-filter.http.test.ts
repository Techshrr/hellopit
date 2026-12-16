import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedTaxonomy } from "@/modules/taxonomy";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

describe("T17 真实 Next.js HTTP 交易区筛选、搜索筛选与联系方式零泄露测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'http-t17-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T17]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t17_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t17-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t17-%'");
    const keys = [
      ...(await redis.keys("*10.171.*")),
      ...(await redis.keys("*http_t17_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t17-tab", name: "T17HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t17-tab",
          slug: "http-t17-trade",
          name: "T17HTTP交易",
          isTradeEnabled: true,
          sortOrder: 1,
        },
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

  it("交易区列表与搜索筛选准确生效，且全文搜索绝不索引或返回联系方式", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.171.0.1",
      },
      body: JSON.stringify({
        email: "http_t17_seller@example.com",
        username: "http_t17_seller",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));
    const userJson = (await regRes.json()) as { user: { publicId: string } };

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 3 WHERE public_id = $1",
      [userJson.user.publicId]
    );

    const secretContact = "HTTP_T17_TG_0099";
    const tSellRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t17-trade",
        title: "[HTTP_T17] 出售二手路由器",
        bodyMarkdown: "千兆双频成色好",
        trade: {
          tradeKind: "sell",
          priceAmount: "120.00",
          currency: "CNY",
          contactInfo: secretContact,
        },
      }),
    });
    expect(tSellRes.status).toBe(201);
    const tSellId = ((await tSellRes.json()) as { topic: { publicId: string } }).topic
      .publicId;

    const tBuyRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t17-trade",
        title: "[HTTP_T17] 求购网线压线钳",
        bodyMarkdown: "同城优先",
        trade: { tradeKind: "buy" },
      }),
    });
    expect(tBuyRes.status).toBe(201);

    // 将出售帖标记为 Completed
    const completeRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${tSellId}/trade-status`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ targetStatus: "Completed" }),
      }
    );
    expect(completeRes.status).toBe(200);

    // 1. Node SSR 筛选 sell + Completed 只展示路由器
    const ssrFiltered = await (
      await fetch(
        `${server.baseUrl}/n/http-t17-trade?tradeKind=sell&tradeStatus=Completed`
      )
    ).text();
    expect(ssrFiltered).toContain("[HTTP_T17] 出售二手路由器");
    expect(ssrFiltered).not.toContain("[HTTP_T17] 求购网线压线钳");

    // 2. REST API 筛选 buy
    const apiBuy = (await (
      await fetch(`${server.baseUrl}/api/v1/topics?node=http-t17-trade&tradeKind=buy`)
    ).json()) as { items: Array<{ title: string }> };
    expect(apiBuy.items.map((i) => i.title)).toEqual(["[HTTP_T17] 求购网线压线钳"]);

    // 3. 搜索筛选与联系方式负向零泄露校验
    const leakCheck = (await (
      await fetch(
        `${server.baseUrl}/api/v1/search?q=${encodeURIComponent(secretContact)}`
      )
    ).json()) as { total: number };
    expect(leakCheck.total).toBe(0);

    const searchTrade = (await (
      await fetch(
        `${server.baseUrl}/api/v1/search?tradeKind=sell&tradeStatus=Completed&node=http-t17-trade`
      )
    ).json()) as { items: Array<{ topicPublicId: string; excerpt: string }> };
    expect(searchTrade.items.map((i) => i.topicPublicId)).toEqual([tSellId]);
    expect(searchTrade.items[0]?.excerpt).not.toContain(secretContact);
  });
});
