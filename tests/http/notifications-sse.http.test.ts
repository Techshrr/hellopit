import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleReplyCreatedNotification } from "@/modules/notification";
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

describe("T18 真实 Next.js HTTP SSE 实时推送、未授权拦截与断线 REST 补齐测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM outbox_events WHERE payload->>'topicPublicId' IN (SELECT public_id FROM topics WHERE title LIKE '[HTTP_T18]%')"
    );
    await pool.query(
      "DELETE FROM notifications WHERE recipient_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t18_%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'http-t18-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T18]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t18_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t18-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t18-%'");
    const keys = [
      ...(await redis.keys("*10.181.*")),
      ...(await redis.keys("*http_t18_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t18-tab", name: "T18HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t18-tab",
          slug: "http-t18-node",
          name: "T18HTTP节点",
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

  it("未验证返回 403，已验证用户可通过真实 SSE 接收通知与主题新回复，断线后经 REST afterId 补齐", async () => {
    const author = await registerUser("http_t18_u1", "10.181.0.1");
    const replier = await registerUser("http_t18_u2", "10.181.0.2");

    // 匿名与未验证账户无法连接 SSE
    const anonStream = await fetch(`${server.baseUrl}/api/v1/notifications/stream`);
    expect(anonStream.status).toBe(401);

    const unverifiedStream = await fetch(`${server.baseUrl}/api/v1/notifications/stream`, {
      headers: { Cookie: author.cookie },
    });
    expect(unverifiedStream.status).toBe(403);

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id IN ($1, $2)",
      [author.publicId, replier.publicId]
    );

    const idRows = await pool.query<{ id: number; public_id: string }>(
      "SELECT id, public_id FROM accounts WHERE public_id IN ($1, $2)",
      [author.publicId, replier.publicId]
    );
    const idByPub = new Map(idRows.rows.map((r) => [r.public_id, r.id]));
    const authorId = idByPub.get(author.publicId)!;
    const replierId = idByPub.get(replier.publicId)!;

    // 作者发布主题
    const topicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: author.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t18-node",
        title: "[HTTP_T18] SSE 实时通知主题",
        bodyMarkdown: "测试实时推送",
      }),
    });
    expect(topicRes.status).toBe(201);
    const topicId = ((await topicRes.json()) as { topic: { publicId: string } }).topic
      .publicId;
    const topicDbRow = await pool.query<{ id: number }>(
      "SELECT id FROM topics WHERE public_id = $1",
      [topicId]
    );

    // 打开真实 HTTP SSE 连接订阅个人通知与当前主题新回复频道
    const abortCtrl = new AbortController();
    const sseRes = await fetch(
      `${server.baseUrl}/api/v1/notifications/stream?topicPublicId=${encodeURIComponent(topicId)}`,
      {
        headers: { Cookie: author.cookie },
        signal: abortCtrl.signal,
      }
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const readUntil = async (predicate: (text: string) => boolean) => {
      for (let i = 0; i < 20; i += 1) {
        if (predicate(buffer)) return buffer;
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      return buffer;
    };

    try {
      await readUntil((txt) => txt.includes("event: connected"));
      expect(buffer).toContain("event: connected");

      // replier 发一条真实回复并触发通知投递与 Redis Pub/Sub 推送
      const r1Res = await fetch(`${server.baseUrl}/api/v1/topics/${topicId}/replies`, {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: replier.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ bodyMarkdown: "第一条 SSE 触发回复" }),
      });
      expect(r1Res.status).toBe(201);
      const r1 = ((await r1Res.json()) as { reply: { publicId: string; floor: number } })
        .reply;

      await handleReplyCreatedNotification(
        { db, redis },
        {
          topicId: topicDbRow.rows[0]!.id,
          topicPublicId: topicId,
          topicTitle: "[HTTP_T18] SSE 实时通知主题",
          topicAuthorAccountId: authorId,
          replyPublicId: r1.publicId,
          floor: r1.floor,
          replyAuthorAccountId: replierId,
          bodyMarkdown: "第一条 SSE 触发回复",
        }
      );

      await readUntil(
        (txt) => txt.includes("event: notification") && txt.includes("event: topic_reply")
      );
      expect(buffer).toContain("event: notification");
      expect(buffer).toContain("event: topic_reply");
    } finally {
      abortCtrl.abort();
      await reader.cancel().catch(() => undefined);
    }

    // 记录第一条通知 ID，模拟客户端断线期间又收到一条回复通知，经 REST ?afterId 完整补齐
    const list1 = (await (
      await fetch(`${server.baseUrl}/api/v1/notifications`, {
        headers: { Cookie: author.cookie },
      })
    ).json()) as { items: Array<{ id: number }>; unreadCount: number };
    expect(list1.items.length).toBe(1);
    const firstId = list1.items[0]!.id;

    await handleReplyCreatedNotification(
      { db, redis },
      {
        topicId: topicDbRow.rows[0]!.id,
        topicPublicId: topicId,
        topicTitle: "[HTTP_T18] SSE 实时通知主题",
        topicAuthorAccountId: authorId,
        replyPublicId: "t18rep000002",
        floor: 2,
        replyAuthorAccountId: replierId,
        bodyMarkdown: "离线期间补齐回复",
      }
    );

    const catchup = (await (
      await fetch(`${server.baseUrl}/api/v1/notifications?afterId=${firstId}`, {
        headers: { Cookie: author.cookie },
      })
    ).json()) as { items: Array<{ floor: number; excerpt: string }>; unreadCount: number };
    expect(catchup.unreadCount).toBe(2);
    expect(catchup.items.map((i) => i.floor)).toEqual([2]);

    // 通知中心 SSR 渲染与全部已读
    const pageHtml = await (
      await fetch(`${server.baseUrl}/notifications`, {
        headers: { Cookie: author.cookie },
      })
    ).text();
    expect(pageHtml).toContain("消息中心");
    expect(pageHtml).toContain("[HTTP_T18] SSE 实时通知主题");

    const markAllRes = await fetch(`${server.baseUrl}/api/v1/notifications/read`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: author.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ all: true }),
    });
    expect(markAllRes.status).toBe(200);
    expect(((await markAllRes.json()) as { unreadCount: number }).unreadCount).toBe(0);
  });
});
