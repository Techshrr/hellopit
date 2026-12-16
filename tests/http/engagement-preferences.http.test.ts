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

describe("T13 真实 Next.js HTTP 收藏、关注与个人 Ignore 信息流隔离测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM bookmarks WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t13_%')"
    );
    await pool.query(
      "DELETE FROM watches WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t13_%')"
    );
    await pool.query(
      "DELETE FROM topic_ignores WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t13_%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T13]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t13_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t13-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t13-%'");
    const keys = [
      ...(await redis.keys("*10.131.*")),
      ...(await redis.keys("*http_t13_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t13-tab", name: "T13HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t13-tab",
          slug: "http-t13-node",
          name: "T13HTTP节点",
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

  it("未验证用户返回 403；已验证用户忽略主题后仅个人 Feed 隐藏，他人与详情页正常可见", async () => {
    const author = await registerUser("http_t13_u1", "10.131.0.1");
    const reader = await registerUser("http_t13_u2", "10.131.0.2");

    // 激活作者先发帖
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id = $1",
      [author.publicId]
    );

    const t1Res = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: author.cookie,
        "Content-Type": "application/json",
        "x-real-ip": "10.131.0.3",
      },
      body: JSON.stringify({
        nodeSlug: "http-t13-node",
        title: "[HTTP_T13] 被忽略与收藏的主题",
        bodyMarkdown: "正文内容",
      }),
    });
    expect(t1Res.status).toBe(201);
    const t1 = ((await t1Res.json()) as { topic: { publicId: string; title: string } }).topic;

    // 未验证 reader 被拒绝
    const unverifiedRes = await fetch(`${server.baseUrl}/api/v1/engagement/bookmarks`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: reader.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ topicPublicId: t1.publicId }),
    });
    expect(unverifiedRes.status).toBe(403);

    // 激活 reader
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id = $1",
      [reader.publicId]
    );

    // reader 收藏、关注并忽略该主题
    expect(
      await (
        await fetch(`${server.baseUrl}/api/v1/engagement/bookmarks`, {
          method: "POST",
          headers: {
            Origin: server.baseUrl,
            Cookie: reader.cookie,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ topicPublicId: t1.publicId }),
        })
      ).json()
    ).toEqual({ bookmarked: true });

    expect(
      await (
        await fetch(`${server.baseUrl}/api/v1/engagement/watches`, {
          method: "POST",
          headers: {
            Origin: server.baseUrl,
            Cookie: reader.cookie,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ topicPublicId: t1.publicId }),
        })
      ).json()
    ).toEqual({ watched: true });

    expect(
      await (
        await fetch(`${server.baseUrl}/api/v1/engagement/ignores`, {
          method: "POST",
          headers: {
            Origin: server.baseUrl,
            Cookie: reader.cookie,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ topicPublicId: t1.publicId }),
        })
      ).json()
    ).toEqual({ ignored: true });

    // reader 自己的 Node SSR 首页与 /api/v1/topics 不再展示该主题
    const readerNodeHtml = await (
      await fetch(`${server.baseUrl}/n/http-t13-node`, {
        headers: { Cookie: reader.cookie },
      })
    ).text();
    expect(readerNodeHtml).not.toContain(t1.title);

    const readerApi = (await (
      await fetch(`${server.baseUrl}/api/v1/topics?node=http-t13-node`, {
        headers: { Cookie: reader.cookie },
      })
    ).json()) as { items: Array<{ publicId: string }> };
    expect(readerApi.items.map((i) => i.publicId)).not.toContain(t1.publicId);

    // 匿名访客 SSR 与详情页依然正常可见
    const anonNodeHtml = await (
      await fetch(`${server.baseUrl}/n/http-t13-node`)
    ).text();
    expect(anonNodeHtml).toContain(t1.title);

    const readerDetailHtml = await (
      await fetch(`${server.baseUrl}/t/${encodeURIComponent(t1.publicId)}`, {
        headers: { Cookie: reader.cookie },
      })
    ).text();
    expect(readerDetailHtml).toContain("已收藏");
    expect(readerDetailHtml).toContain("已关注");
    expect(readerDetailHtml).toContain("取消忽略");

    const settingsHtml = await (
      await fetch(`${server.baseUrl}/center?tab=bookmarks`, {
        headers: { Cookie: reader.cookie },
      })
    ).text();
    expect(settingsHtml).toContain("我的收藏夹（1）");
    expect(settingsHtml).toContain("已忽略的帖子（1）");

    // 取消忽略后立即恢复出现在 reader Node SSR 中
    await fetch(`${server.baseUrl}/api/v1/engagement/ignores`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: reader.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ topicPublicId: t1.publicId }),
    });
    const restoredHtml = await (
      await fetch(`${server.baseUrl}/n/http-t13-node`, {
        headers: { Cookie: reader.cookie },
      })
    ).text();
    expect(restoredHtml).toContain(t1.title);
  });
});
