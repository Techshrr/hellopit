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

describe("T16 真实 Next.js HTTP Trade Topic 全链路隐私防爬、状态流转与禁止公共缓存测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'http-t16-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T16]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t16_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t16-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t16-%'");
    const keys = [
      ...(await redis.keys("*10.161.*")),
      ...(await redis.keys("*http_t16_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t16-tab", name: "T16HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t16-tab",
          slug: "http-t16-trade",
          name: "T16HTTP交易",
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

  async function registerUser(username: string, ip: string) {
    const res = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": ip,
      },
      body: JSON.stringify({
        email: `${username}@example.com`,
        username,
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(res.status).toBe(201);
    const cookie = extractSessionCookie(res.headers.get("set-cookie"));
    const json = (await res.json()) as { user: { publicId: string } };
    return { cookie, publicId: json.user.publicId };
  }

  it("SSR、RSC 载荷与 REST API 对无权用户绝不泄露联系方式且禁止公共缓存", async () => {
    const seller = await registerUser("http_t16_seller", "10.161.0.1");
    const tl0Viewer = await registerUser("http_t16_tl0", "10.161.0.2");
    const tl1Viewer = await registerUser("http_t16_tl1", "10.161.0.3");
    const unverifiedViewer = await registerUser("http_t16_unv", "10.161.0.4");

    // 激活 seller(TL3)、tl0Viewer(TL0)、tl1Viewer(TL1)
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 3 WHERE public_id = $1",
      [seller.publicId]
    );
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 0 WHERE public_id = $1",
      [tl0Viewer.publicId]
    );
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id = $1",
      [tl1Viewer.publicId]
    );

    const secretContact = "TG_SECRET_HANDLE_9981";
    // TL0 试图发布 Trade Topic 返回 403
    const tl0Post = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: tl0Viewer.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t16-trade",
        title: "[HTTP_T16] TL0 不应成功",
        bodyMarkdown: "测试正文",
        trade: { tradeKind: "sell", isNegotiable: true },
      }),
    });
    expect(tl0Post.status).toBe(403);

    // TL3 卖家正常发布
    const createRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: seller.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t16-trade",
        title: "[HTTP_T16] 出售测试显示器",
        bodyMarkdown: "成色极好，仅支持当面验机。",
        trade: {
          tradeKind: "sell",
          priceAmount: "1500.00",
          currency: "CNY",
          contactInfo: secretContact,
          contactVisibility: "tl1",
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const topicId = ((await createRes.json()) as { topic: { publicId: string } }).topic
      .publicId;

    // 匿名访客、未验证账户、TL0 均无法在 SSR HTML / RSC Payload / REST API 获取联系方式
    const unauthorizedHeaders: Array<Record<string, string>> = [
      {},
      { Cookie: unverifiedViewer.cookie },
      { Cookie: tl0Viewer.cookie },
    ];
    for (const headers of unauthorizedHeaders) {
      const ssrRes = await fetch(`${server.baseUrl}/t/${topicId}`, { headers });
      expect(ssrRes.status).toBe(200);
      expect(await ssrRes.text()).not.toContain(secretContact);

      const rscRes = await fetch(`${server.baseUrl}/t/${topicId}`, {
        headers: { ...headers, RSC: "1" },
      });
      expect(await rscRes.text()).not.toContain(secretContact);

      const apiRes = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}`, { headers });
      expect(apiRes.status).toBe(200);
      expect(apiRes.headers.get("cache-control")).toContain("no-store");
      expect(await apiRes.text()).not.toContain(secretContact);
    }

    // TL1 已验证用户正常看到联系方式
    const tl1Ssr = await fetch(`${server.baseUrl}/t/${topicId}`, {
      headers: { Cookie: tl1Viewer.cookie },
    });
    expect(await tl1Ssr.text()).toContain(secretContact);

    const tl1Api = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}`, {
      headers: { Cookie: tl1Viewer.cookie },
    });
    expect(tl1Api.headers.get("cache-control")).toContain("no-store");
    expect(await tl1Api.text()).toContain(secretContact);

    // 作者切换状态为 Completed 并重激活为 Active
    const completeRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${topicId}/trade-status`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: seller.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ targetStatus: "Completed" }),
      }
    );
    expect(completeRes.status).toBe(200);

    const reactivateRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${topicId}/trade-status`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: seller.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ targetStatus: "Active" }),
      }
    );
    expect(reactivateRes.status).toBe(200);
  });
});
