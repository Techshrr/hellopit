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

describe("T11 真实 Next.js HTTP 限时编辑、撤回占位与 Append 渲染测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM appends WHERE target_id IN (SELECT id FROM topics WHERE title LIKE '[HTTP_T11]%')"
    );
    await pool.query(
      "DELETE FROM appends WHERE target_id IN (SELECT r.id FROM replies r INNER JOIN topics t ON r.topic_id = t.id WHERE t.title LIKE '[HTTP_T11]%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T11]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t11_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t11-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t11-%'");
    const keys = [
      ...(await redis.keys("*10.111.*")),
      ...(await redis.keys("*http_t11_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t11-tab", name: "T11HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t11-tab",
          slug: "http-t11-node",
          name: "T11HTTP节点",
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

  it("应通过真实 HTTP 验证 Topic/Reply 编辑与限制、Reply 撤回占位保留楼层及 Append 时间线渲染", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.111.0.1",
      },
      body: JSON.stringify({
        email: "http_t11_u1@example.com",
        username: "http_t11_u1",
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

    const createTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t11-node",
        title: "[HTTP_T11] 初始标题",
        bodyMarkdown: "初始主楼内容",
      }),
    });
    expect(createTopicRes.status).toBe(201);
    const topicId = ((await createTopicRes.json()) as { topic: { publicId: string } }).topic.publicId;

    // 无 Reply 时 PATCH 编辑 Topic 成功
    const editTopicRes = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        title: "[HTTP_T11] 修订标题",
        bodyMarkdown: "修订主楼内容",
      }),
    });
    expect(editTopicRes.status).toBe(200);

    // 发表 #1 与 #2 回复
    const r1Res = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}/replies`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ bodyMarkdown: "首楼评论" }),
    });
    expect(r1Res.status).toBe(201);
    const r1Id = ((await r1Res.json()) as { reply: { publicId: string } }).reply.publicId;

    const r2Res = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}/replies`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ bodyMarkdown: "二楼稳固占位" }),
    });
    expect(r2Res.status).toBe(201);

    // 已有 Reply 后再编辑 Topic -> 409 TOPIC_HAS_REPLIES
    const blockedEdit = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ bodyMarkdown: "有回复后尝试修改" }),
    });
    expect(blockedEdit.status).toBe(409);

    // 即使已有 #2，仍可限时编辑与撤回 #1
    const editR1 = await fetch(`${server.baseUrl}/api/v1/replies/${r1Id}`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ bodyMarkdown: "首楼修改版" }),
    });
    expect(editR1.status).toBe(200);

    const withdrawR1 = await fetch(`${server.baseUrl}/api/v1/replies/${r1Id}/withdraw`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: "{}",
    });
    expect(withdrawR1.status).toBe(200);

    // 追加 Topic Append
    const appendRes = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}/appends`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ bodyMarkdown: "主楼最新进展 Append" }),
    });
    expect(appendRes.status).toBe(201);

    // 验证 SSR 页面渲染 Append、#1 撤回占位、#2 保持 2 楼不漂移
    const ssrRes = await fetch(`${server.baseUrl}/t/${topicId}`);
    expect(ssrRes.status).toBe(200);
    const html = await ssrRes.text();
    expect(html).toContain("[HTTP_T11] 修订标题");
    expect(html).toContain("补充内容 #1");
    expect(html).toContain("主楼最新进展 Append");
    expect(html).toContain("该楼层内容已被作者撤回");
    expect(html).toContain('id="reply-2"');
    expect(html).toContain("二楼稳固占位");
  });
});
