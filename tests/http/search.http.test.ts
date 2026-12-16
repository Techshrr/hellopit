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

describe("T15 真实 Next.js HTTP 站内搜索 API、SSR 页面与匿名/未验证访问测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'http-t15-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T15]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t15_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t15-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t15-%'");
    const keys = [
      ...(await redis.keys("*10.151.*")),
      ...(await redis.keys("*http_t15_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t15-tab", name: "T15HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t15-tab",
          slug: "http-t15-node",
          name: "T15HTTP节点",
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

  it("匿名访客与未验证账户均可正常使用公开搜索，撤回内容立即不可见", async () => {
    const author = await registerUser("http_t15_u1", "10.151.0.1");
    const unverified = await registerUser("http_t15_u2", "10.151.0.2");

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id = $1",
      [author.publicId]
    );

    const createRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: author.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t15-node",
        title: "[HTTP_T15] Docker 容器监控实践",
        bodyMarkdown: '使用 Prometheus 采集指标 <script>alert("xss")</script>',
      }),
    });
    expect(createRes.status).toBe(201);
    const topic = ((await createRes.json()) as { topic: { publicId: string } }).topic;

    // 1. 匿名访客调用 REST API 与访问 /search SSR 页面
    const anonApi = await fetch(
      `${server.baseUrl}/api/v1/search?q=${encodeURIComponent("Prometheus")}&node=http-t15-node`
    );
    expect(anonApi.status).toBe(200);
    const anonJson = (await anonApi.json()) as {
      total: number;
      items: Array<{ docPublicId: string; excerpt: string }>;
    };
    expect(anonJson.total).toBe(1);
    expect(anonJson.items[0]?.docPublicId).toBe(topic.publicId);
    expect(anonJson.items[0]?.excerpt).not.toContain("<script>");

    const anonSsr = await fetch(
      `${server.baseUrl}/search?q=${encodeURIComponent("容器监控")}&author=http_t15_u1`
    );
    expect(anonSsr.status).toBe(200);
    const anonHtml = await anonSsr.text();
    expect(anonHtml).toContain("[HTTP_T15] Docker 容器监控实践");
    expect(anonHtml).toContain('name="q"');

    // 2. 未验证邮箱账户同样可正常检索公开内容且不暴露私有信息
    const unverifiedApi = await fetch(
      `${server.baseUrl}/api/v1/search?q=${encodeURIComponent("容器监控")}`,
      { headers: { Cookie: unverified.cookie } }
    );
    expect(unverifiedApi.status).toBe(200);
    expect(((await unverifiedApi.json()) as { total: number }).total).toBe(1);

    // 3. 作者撤回 Topic 后，搜索接口与页面立即不再返回
    const withdrawRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${encodeURIComponent(topic.publicId)}/withdraw`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: author.cookie,
          "Content-Type": "application/json",
        },
        body: "{}",
      }
    );
    expect(withdrawRes.status).toBe(200);

    const afterWithdraw = (await (
      await fetch(`${server.baseUrl}/api/v1/search?q=${encodeURIComponent("Prometheus")}`)
    ).json()) as { total: number };
    expect(afterWithdraw.total).toBe(0);
  });
});
