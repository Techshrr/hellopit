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

describe("T19 真实 Next.js HTTP 举报、治理权限边界、禁言与审计台测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM moderation_logs WHERE actor_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t19_%')"
    );
    await pool.query(
      "DELETE FROM reports WHERE reporter_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t19_%')"
    );
    await pool.query(
      "DELETE FROM node_moderators WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t19_%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'http-t19-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T19]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t19_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t19-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t19-%'");
    const keys = [
      ...(await redis.keys("*10.191.*")),
      ...(await redis.keys("*http_t19_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t19-tab", name: "T19HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t19-tab",
          slug: "http-t19-node",
          name: "T19HTTP节点",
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

  it("普通成员访问治理接口返回 403；Moderator 可处理举报、执行 Topic 治理与禁言并查看审计台", async () => {
    const mod = await registerUser("http_t19_mod", "10.191.0.1");
    const member = await registerUser("http_t19_mem", "10.191.0.2");

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), role = 'moderator', trust_level = 4 WHERE public_id = $1",
      [mod.publicId]
    );
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), role = 'member', trust_level = 1 WHERE public_id = $1",
      [member.publicId]
    );

    const topicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t19-node",
        title: "[HTTP_T19] 待治理测试帖",
        bodyMarkdown: "测试举报与治理流程",
      }),
    });
    expect(topicRes.status).toBe(201);
    const topicId = ((await topicRes.json()) as { topic: { publicId: string } }).topic
      .publicId;

    // 普通成员无法访问举报队列与日志
    expect(
      (
        await fetch(`${server.baseUrl}/api/v1/moderation/reports`, {
          headers: { Cookie: member.cookie },
        })
      ).status
    ).toBe(403);
    const deniedHtml = await (
      await fetch(`${server.baseUrl}/moderation`, {
        headers: { Cookie: member.cookie },
      })
    ).text();
    expect(deniedHtml).toContain("无权访问社区治理与审计页面");

    // 成员提交举报
    const reportRes = await fetch(`${server.baseUrl}/api/v1/moderation/reports`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        targetType: "topic",
        targetPublicId: topicId,
        reason: "测试违规内容举报",
      }),
    });
    expect(reportRes.status).toBe(201);
    const reportPublicId = (
      (await reportRes.json()) as { report: { publicId: string } }
    ).report.publicId;

    // Moderator 处理举报、置顶锁定并禁言作者
    const resolveRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/reports/${reportPublicId}`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ resolutionStatus: "resolved", note: "核实处置" }),
      }
    );
    expect(resolveRes.status).toBe(200);

    const pinRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${topicId}`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "pin", reason: "置顶公告" }),
      }
    );
    expect(pinRes.status).toBe(200);

    const muteRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/accounts/${member.publicId}/mute`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ durationHours: 24, reason: "测试禁言 24h" }),
      }
    );
    expect(muteRes.status).toBe(200);

    // 被禁言用户立即无法发帖
    const mutedPost = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "http-t19-node",
        title: "[HTTP_T19] 禁言拦截",
        bodyMarkdown: "不得通过",
      }),
    });
    expect(mutedPost.status).toBe(403);
    expect(
      ((await mutedPost.json()) as { error: { code: string } }).error.code
    ).toBe("ACCOUNT_MUTED");

    // /moderation 审计台 SSR 正常渲染操作日志
    const modPageHtml = await (
      await fetch(`${server.baseUrl}/moderation`, {
        headers: { Cookie: mod.cookie },
      })
    ).text();
    expect(modPageHtml).toContain("社区治理与审计日志工作台");
    expect(modPageHtml).toContain("topic_pin");
    expect(modPageHtml).toContain("account_mute");
  });
});
