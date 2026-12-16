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

describe("T20 真实 Next.js HTTP 隐藏 404、Sitemap 排除、Disputed 警示页与争议处置测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM purge_tombstones WHERE purged_by_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t20_%')"
    );
    await pool.query(
      "DELETE FROM moderation_logs WHERE actor_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t20_%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'http-t20-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T20]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t20_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t20-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t20-%'");
    const keys = [
      ...(await redis.keys("*10.201.*")),
      ...(await redis.keys("*http_t20_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t20-tab", name: "T20HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t20-tab",
          slug: "http-t20-trade",
          name: "T20HTTP交易",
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

  it("隐藏 Topic 对无权用户返回 404 且从 Sitemap 剔除；Disputed 保持 200 警示页并禁止作者解除", async () => {
    const mod = await registerUser("http_t20_mod", "10.201.0.1");
    const seller = await registerUser("http_t20_seller", "10.201.0.2");
    const reader = await registerUser("http_t20_reader", "10.201.0.3");

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), role = 'moderator', trust_level = 4 WHERE public_id = $1",
      [mod.publicId]
    );
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), role = 'member', trust_level = 3 WHERE public_id = $1",
      [seller.publicId]
    );
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), role = 'member', trust_level = 1 WHERE public_id = $1",
      [reader.publicId]
    );

    const hiddenTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: seller.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t20-trade",
        title: "[HTTP_T20] 违规隐藏帖",
        bodyMarkdown: "违反规范 HTTP_T20_HIDE_KW",
      }),
    });
    expect(hiddenTopicRes.status).toBe(201);
    const hiddenTopicId = (
      (await hiddenTopicRes.json()) as { topic: { publicId: string } }
    ).topic.publicId;

    const tradeTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: seller.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t20-trade",
        title: "[HTTP_T20] 争议交易帖",
        bodyMarkdown: "交易详情",
        trade: { tradeKind: "sell", priceAmount: "300.00", currency: "CNY" },
      }),
    });
    expect(tradeTopicRes.status).toBe(201);
    const tradeTopicId = (
      (await tradeTopicRes.json()) as { topic: { publicId: string } }
    ).topic.publicId;

    // 1. Moderator 隐藏普通贴 -> 匿名与普通用户均返回 404，且不在 Sitemap 与搜索结果中
    const hideRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${hiddenTopicId}/hide`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reason: "违规内容隐藏" }),
      }
    );
    expect(hideRes.status).toBe(200);

    expect((await fetch(`${server.baseUrl}/t/${hiddenTopicId}`)).status).toBe(404);
    expect(
      (
        await fetch(`${server.baseUrl}/api/v1/topics/${hiddenTopicId}`, {
          headers: { Cookie: reader.cookie },
        })
      ).status
    ).toBe(404);
    expect(
      (
        await fetch(`${server.baseUrl}/t/${hiddenTopicId}`, {
          headers: { Cookie: seller.cookie },
        })
      ).status
    ).toBe(200);
    expect(
      await (await fetch(`${server.baseUrl}/sitemap.xml`)).text()
    ).not.toContain(hiddenTopicId);
    expect(
      ((await (await fetch(`${server.baseUrl}/api/v1/search?q=HTTP_T20_HIDE_KW`)).json()) as { total: number }).total
    ).toBe(0);

    // 2. Moderator 触发 Disputed 争议冻结 -> 禁止普通隐藏 (409)、访客仍看得到公开警示页 (200)
    const freezeRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/trades/${tradeTopicId}/dispute`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reason: "买家发起交易纠纷" }),
      }
    );
    expect(freezeRes.status).toBe(200);

    const hideDisputed = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${tradeTopicId}/hide`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reason: "不得隐藏争议贴" }),
      }
    );
    expect(hideDisputed.status).toBe(409);

    const disputedPage = await fetch(`${server.baseUrl}/t/${tradeTopicId}`);
    expect(disputedPage.status).toBe(200);
    expect(await disputedPage.text()).toContain("争议冻结警示");

    // 作者越权解除争议返回 403；Moderator 正常解除并返回 200
    const authorResolve = await fetch(
      `${server.baseUrl}/api/v1/moderation/trades/${tradeTopicId}/resolve-dispute`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: seller.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ restoreStatus: "Active", reason: "越权" }),
      }
    );
    expect(authorResolve.status).toBe(403);

    const modResolve = await fetch(
      `${server.baseUrl}/api/v1/moderation/trades/${tradeTopicId}/resolve-dispute`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ restoreStatus: "Completed", reason: "仲裁确认交割完成" }),
      }
    );
    expect(modResolve.status).toBe(200);
  });
});
