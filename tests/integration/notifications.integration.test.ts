import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createReply, createTopic, type DiscussionDeps } from "@/modules/discussion";
import { toggleUpvote, toggleWatch, type CreditPolicyConfig } from "@/modules/engagement";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import {
  getUnreadNotificationCount,
  listNotifications,
  markNotificationsRead,
} from "@/modules/notification";
import { seedTaxonomy } from "@/modules/taxonomy";
import { processIdempotentWorkerJob } from "@/worker/jobs";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing");
  return decodeURIComponent(m[1]);
}

const TEST_CREDIT_POLICY: CreditPolicyConfig = {
  checkinPoints: 10,
  topicUpvotePoints: 5,
  replyUpvotePoints: 3,
  dailyCreditCap: 50,
  mutualUpvoteCooldownMinutes: 0,
};

describe("T18 Outbox 持久化通知、Watch/@提及去重与 Upvote 同对象聚合集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-10-15T00:00:00.000Z"));
  const testQueueName = "t18-notify-test";

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-10-15T00:00:00.000Z"));
    await pool.query("DELETE FROM processed_jobs WHERE queue_name = $1", [testQueueName]);
    await pool.query(
      "DELETE FROM outbox_events WHERE payload->>'topicPublicId' IN (SELECT public_id FROM topics WHERE title LIKE '[T18]%')"
    );
    await pool.query(
      "DELETE FROM notifications WHERE recipient_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't18_%')"
    );
    await pool.query(
      "DELETE FROM watches WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't18_%')"
    );
    await pool.query(
      "DELETE FROM credit_ledger WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't18_%')"
    );
    await pool.query(
      "DELETE FROM upvotes WHERE voter_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't18_%') OR target_author_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't18_%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 't18-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[T18]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't18_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't18-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't18-%'");
    const keys = [
      ...(await redis.keys("*10.180.*")),
      ...(await redis.keys("*t18_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
  });

  beforeEach(async () => {
    await cleanup();
    await seedTaxonomy(db, {
      tabs: [{ slug: "t18-tab", name: "T18频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t18-tab", slug: "t18-node", name: "T18节点", sortOrder: 1 }],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createVerifiedMember(username: string, trustLevel = 1) {
    const reg = await registerWithEmail(
      {
        db,
        redis,
        mailAdapter,
        turnstileAdapter,
        clock,
        appUrl: "http://127.0.0.1:3000",
      },
      {
        email: `${username}@example.com`,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        remoteIp: "10.180.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db, clock }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ trustLevel })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId };
  }

  async function flushTopicOutbox(topicPublicId: string) {
    const events = await pool.query<{
      id: number;
      event_type: string;
      idempotency_key: string;
      payload: Record<string, unknown>;
    }>(
      `SELECT id, event_type, idempotency_key, payload
       FROM outbox_events
       WHERE payload->>'topicPublicId' = $1 AND status = 'pending'
       ORDER BY id ASC`,
      [topicPublicId]
    );

    for (const evt of events.rows) {
      await processIdempotentWorkerJob(
        db,
        testQueueName,
        `outbox-${evt.idempotency_key}`,
        evt.event_type,
        evt.payload,
        { clock, redis }
      );
      await pool.query(
        "UPDATE outbox_events SET status = 'dispatched', processed_at = NOW() WHERE id = $1",
        [evt.id]
      );
    }
  }

  it("Outbox 投递应准确分发回复/@提及/Watch 通知且不自通知，多次同对象 Upvote 应聚合为一条记录", async () => {
    const author = await createVerifiedMember("t18_author");
    const watcher = await createVerifiedMember("t18_watcher");
    const mentioned = await createVerifiedMember("t18_mentioned");
    const replier = await createVerifiedMember("t18_replier");
    const v1 = await createVerifiedMember("t18_v1");
    const v2 = await createVerifiedMember("t18_v2");
    const v3 = await createVerifiedMember("t18_v3");

    const topic = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t18-node",
      title: "[T18] 实时通知测试主题",
      bodyMarkdown: "讨论 Outbox 与通知聚合。",
    });

    await toggleWatch(db, {
      accountId: watcher.accountId,
      topicPublicId: topic.publicId,
    });
    await toggleWatch(db, {
      accountId: replier.accountId,
      topicPublicId: topic.publicId,
    });

    // replier 回复并同时 @t18_mentioned 与 @t18_replier（不应对 replier 自发通知）
    await createReply(makeDiscussionDeps(), {
      topicPublicId: topic.publicId,
      authorAccountId: replier.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "请教一下 @t18_mentioned 和 @t18_replier 这个问题怎么看？",
    });

    await flushTopicOutbox(topic.publicId);

    const mentionedList = await listNotifications(db, mentioned.accountId);
    expect(mentionedList.items.map((n) => n.type)).toEqual(["mention"]);

    const watcherList = await listNotifications(db, watcher.accountId);
    expect(watcherList.items.map((n) => n.type)).toEqual(["watch_reply"]);

    const replierCount = await getUnreadNotificationCount(db, replier.accountId);
    expect(replierCount).toBe(0);

    // 3 位用户连续给同一 Topic 点赞 -> 仅产生并更新 1 条聚合通知（aggregateCount = 3）
    for (const voter of [v1, v2, v3]) {
      await toggleUpvote(
        { db, clock, creditPolicy: TEST_CREDIT_POLICY },
        {
          voterAccountId: voter.accountId,
          voterTrustLevel: 1,
          targetType: "topic",
          targetPublicId: topic.publicId,
        }
      );
    }
    await flushTopicOutbox(topic.publicId);

    const authorList = await listNotifications(db, author.accountId);
    const upvoteAgg = authorList.items.filter((i) => i.type === "upvote_aggregate");
    expect(upvoteAgg).toHaveLength(1);
    expect(upvoteAgg[0]?.aggregateCount).toBe(3);

    // 标为全部已读
    const readRes = await markNotificationsRead(db, author.accountId, { all: true });
    expect(readRes.unreadCount).toBe(0);
  });
});
