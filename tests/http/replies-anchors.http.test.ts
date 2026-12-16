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

describe("T10 真实 Next.js HTTP 线性回复、跨页锚点 SSR 与预览测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T10]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t10_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t10-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t10-%'");
    const keys = [
      ...(await redis.keys("*10.101.*")),
      ...(await redis.keys("*http_t10_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t10-tab", name: "T10HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t10-tab",
          slug: "http-t10-node",
          name: "T10HTTP节点",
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

  it("真实 HTTP 应支持发布回复、分页查询、单楼层预览与 ?floor=N 跨页 SSR 直达", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.101.0.1",
      },
      body: JSON.stringify({
        email: "http_t10_u1@example.com",
        username: "http_t10_u1",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));
    const regJson = (await regRes.json()) as { user: { publicId: string } };

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id = $1",
      [regJson.user.publicId]
    );

    const topicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t10-node",
        title: "[HTTP_T10] 多页楼层跨页锚点测试",
        bodyMarkdown: "主楼正文内容",
      }),
    });
    expect(topicRes.status).toBe(201);
    const topicId = ((await topicRes.json()) as { topic: { publicId: string } }).topic.publicId;

    // 连续发布 4 条回复
    for (let i = 1; i <= 4; i++) {
      const replyRes = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}/replies`, {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({
          bodyMarkdown: i === 3 ? "第3楼引用 #1 与 @http_t10_u1" : `第${i}楼测试回复内容`,
        }),
      });
      expect(replyRes.status).toBe(201);
    }

    // 分页 API：第 2 页（每页 2 条）返回 #3 与 #4
    const page2Res = await fetch(
      `${server.baseUrl}/api/v1/topics/${topicId}/replies?page=2&pageSize=2`
    );
    expect(page2Res.status).toBe(200);
    const page2Json = (await page2Res.json()) as {
      items: Array<{ floor: number }>;
      totalFloors: number;
      totalPages: number;
    };
    expect(page2Json.totalFloors).toBe(4);
    expect(page2Json.totalPages).toBe(2);
    expect(page2Json.items.map((r) => r.floor)).toEqual([3, 4]);

    // 单楼层预览接口
    const previewRes = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}/replies/3`);
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as { reply: { floor: number; bodyHtml: string } };
    expect(previewJson.reply.floor).toBe(3);
    expect(previewJson.reply.bodyHtml).toContain('data-floor-ref="1"');
    expect(previewJson.reply.bodyHtml).toContain('data-mention-username="http_t10_u1"');

    // SSR 直接按 ?floor=3&pageSize=2 命中第 2 页，直接渲染 #reply-3 与 #reply-4
    const anchorSsr = await fetch(
      `${server.baseUrl}/t/${topicId}?floor=3&pageSize=2`
    );
    expect(anchorSsr.status).toBe(200);
    const anchorHtml = await anchorSsr.text();
    expect(anchorHtml).toContain('id="reply-3"');
    expect(anchorHtml).toContain('id="reply-4"');
    expect(anchorHtml).not.toContain('id="reply-1"');
  });
});
