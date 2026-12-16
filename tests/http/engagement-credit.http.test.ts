import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CREDIT_POLICY_CONFIG_KEY, type CreditPolicyConfig } from "@/modules/engagement";
import { seedTaxonomy } from "@/modules/taxonomy";
import { getSystemConfig, upsertSystemConfig } from "@/shared/config/system-config-store";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { systemConfigs } from "@/shared/db/system-schema";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

const HTTP_TEST_POLICY: CreditPolicyConfig = {
  checkinPoints: 10,
  topicUpvotePoints: 5,
  replyUpvotePoints: 3,
  dailyCreditCap: 50,
  mutualUpvoteCooldownMinutes: 60,
};

describe("T12 真实 Next.js HTTP Upvote、每日签到与积分账本测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  let priorPolicy: CreditPolicyConfig | null = null;

  async function cleanup() {
    await pool.query(
      "DELETE FROM credit_ledger WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t12_%')"
    );
    await pool.query(
      "DELETE FROM daily_checkins WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t12_%')"
    );
    await pool.query(
      "DELETE FROM upvotes WHERE voter_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t12_%') OR target_author_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t12_%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T12]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t12_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t12-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t12-%'");
    const keys = [
      ...(await redis.keys("*10.121.*")),
      ...(await redis.keys("*http_t12_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
    priorPolicy = await getSystemConfig<CreditPolicyConfig>(db, CREDIT_POLICY_CONFIG_KEY);
    await upsertSystemConfig(
      db,
      CREDIT_POLICY_CONFIG_KEY,
      HTTP_TEST_POLICY,
      "HTTP integration test credit policy"
    );

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t12-tab", name: "T12HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t12-tab",
          slug: "http-t12-node",
          name: "T12HTTP节点",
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
    if (priorPolicy !== null) {
      await upsertSystemConfig(db, CREDIT_POLICY_CONFIG_KEY, priorPolicy);
    } else {
      await db
        .delete(systemConfigs)
        .where(eq(systemConfigs.key, CREDIT_POLICY_CONFIG_KEY));
    }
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

  it("未验证账户应返回 403，已验证账户可完成签到、点赞、查询流水与 SSR 渲染", async () => {
    const author = await registerUser("http_t12_u1", "10.121.0.1");
    const voter = await registerUser("http_t12_u2", "10.121.0.2");

    // 未验证账户调用签到应返回 403 EMAIL_NOT_VERIFIED
    const unverifiedCheckin = await fetch(`${server.baseUrl}/api/v1/engagement/checkin`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: voter.cookie,
      },
    });
    expect(unverifiedCheckin.status).toBe(403);
    expect(
      ((await unverifiedCheckin.json()) as { error: { code: string } }).error.code
    ).toBe("EMAIL_NOT_VERIFIED");

    // 激活双账号并设为 TL1
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id IN ($1, $2)",
      [author.publicId, voter.publicId]
    );

    // 每日签到 + 重复签到幂等
    const c1 = await fetch(`${server.baseUrl}/api/v1/engagement/checkin`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: voter.cookie },
    });
    expect(c1.status).toBe(200);
    expect(await c1.json()).toMatchObject({
      checkedIn: true,
      alreadyCheckedIn: false,
      creditAwarded: 10,
    });

    const c2 = await fetch(`${server.baseUrl}/api/v1/engagement/checkin`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: voter.cookie },
    });
    expect(c2.status).toBe(200);
    expect(await c2.json()).toMatchObject({
      checkedIn: false,
      alreadyCheckedIn: true,
      creditAwarded: 0,
    });

    // u1 发帖与回复
    const topicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: author.cookie,
        "Content-Type": "application/json",
        "x-real-ip": "10.121.0.3",
      },
      body: JSON.stringify({
        nodeSlug: "http-t12-node",
        title: "[HTTP_T12] 点赞与积分测试帖",
        bodyMarkdown: "测试赞同交互与流水记账",
      }),
    });
    expect(topicRes.status).toBe(201);
    const topicJson = (await topicRes.json()) as { topic: { publicId: string } };

    const replyRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${encodeURIComponent(topicJson.topic.publicId)}/replies`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: author.cookie,
          "Content-Type": "application/json",
          "x-real-ip": "10.121.0.4",
        },
        body: JSON.stringify({ bodyMarkdown: "作者补充回复" }),
      }
    );
    expect(replyRes.status).toBe(201);
    const replyJson = (await replyRes.json()) as { reply: { publicId: string } };

    // u2 给主题和回复点赞
    const upTopic = await fetch(`${server.baseUrl}/api/v1/engagement/upvotes`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: voter.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        targetType: "topic",
        targetPublicId: topicJson.topic.publicId,
      }),
    });
    expect(upTopic.status).toBe(200);
    expect(await upTopic.json()).toEqual({
      upvoted: true,
      upvoteCount: 1,
      creditDelta: 5,
    });

    const upReply = await fetch(`${server.baseUrl}/api/v1/engagement/upvotes`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: voter.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        targetType: "reply",
        targetPublicId: replyJson.reply.publicId,
      }),
    });
    expect(upReply.status).toBe(200);
    expect(await upReply.json()).toEqual({
      upvoted: true,
      upvoteCount: 1,
      creditDelta: 3,
    });

    // u1 查询自己 Credit Ledger 汇总（5 + 3 = 8）
    const creditsRes = await fetch(`${server.baseUrl}/api/v1/engagement/credits`, {
      headers: { Cookie: author.cookie },
    });
    expect(creditsRes.status).toBe(200);
    expect(await creditsRes.json()).toMatchObject({
      totalCredit: 8,
      checkedInToday: false,
    });

    // 真实 SSR 验证：详情页与设置页正常渲染最新数字
    const detailHtml = await (
      await fetch(`${server.baseUrl}/t/${encodeURIComponent(topicJson.topic.publicId)}`, {
        headers: { Cookie: voter.cookie },
      })
    ).text();
    expect(detailHtml).toContain("点赞 1");
    const homeHtml = await (
      await fetch(`${server.baseUrl}/`, {
        headers: { Cookie: voter.cookie },
      })
    ).text();
    expect(homeHtml).toContain("每日签到");

    const settingsHtml = await (
      await fetch(`${server.baseUrl}/center?tab=credits`, {
        headers: { Cookie: author.cookie },
      })
    ).text();
    expect(settingsHtml).toContain("总积分：8");
    expect(settingsHtml).toContain("内容获赞奖励");
  });
});
