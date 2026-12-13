import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createAppend,
  createReply,
  createTopic,
  editReply,
  editTopic,
  getPublicTopicByPublicId,
  listTopics,
  listTopicReplies,
  withdrawReply,
  withdrawTopic,
  type DiscussionDeps,
} from "@/modules/discussion";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { seedTaxonomy } from "@/modules/taxonomy";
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

describe("T11 限时编辑撤回、软删除楼层不漂移与不可变 Append 真实 PG/Redis 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-06-01T00:00:00.000Z"));

  const makeDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-06-01T00:00:00.000Z"));
    await pool.query(
      "DELETE FROM appends WHERE target_id IN (SELECT id FROM topics WHERE title LIKE '[T11]%')"
    );
    await pool.query(
      "DELETE FROM appends WHERE target_id IN (SELECT r.id FROM replies r INNER JOIN topics t ON r.topic_id = t.id WHERE t.title LIKE '[T11]%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[T11]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't11_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't11-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't11-%'");
    const keys = [
      ...(await redis.keys("*10.110.*")),
      ...(await redis.keys("*t11_*")),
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
      tabs: [{ slug: "t11-tab", name: "T11频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t11-tab", slug: "t11-node", name: "T11节点", sortOrder: 1 }],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createVerifiedMember(username: string) {
    const reg = await registerWithEmail(
      {
        db,
        redis,
        mailAdapter,
        turnstileAdapter,
        appUrl: "http://127.0.0.1:3000",
      },
      {
        email: `${username}@example.com`,
        username,
        password: "Password123!",
        turnstileToken: "ok-token",
        remoteIp: "10.110.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ trustLevel: 1 })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId };
  }

  it("Topic 10 分钟内无 Reply 可编辑或撤回，一旦有 Reply 或超时立即拒绝，并发撤回与 Reply #1 严格互斥", async () => {
    const author = await createVerifiedMember("t11_author");
    const replier = await createVerifiedMember("t11_replier");
    const deps = makeDeps();

    // 1. 无 Reply 且在 10 分钟内 -> 可编辑（不更新 lastActiveAt）与可撤回占位
    const tWithdraw = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t11-node",
      title: "[T11] 原始待撤回主题",
      bodyMarkdown: "初始原文内容",
    });

    clock.advanceBy(3 * 60 * 1000);
    const edited = await editTopic(deps, {
      topicPublicId: tWithdraw.publicId,
      actorAccountId: author.accountId,
      actorTrustLevel: 1,
      title: "[T11] 限时修改后标题",
      bodyMarkdown: "修改后正文",
    });
    expect(edited.title).toBe("[T11] 限时修改后标题");

    const afterEditRow = await getPublicTopicByPublicId(db, tWithdraw.publicId);
    expect(afterEditRow?.lastActiveAt).toBe(tWithdraw.lastActiveAt);

    const withdrawn = await withdrawTopic(deps, {
      topicPublicId: tWithdraw.publicId,
      actorAccountId: author.accountId,
    });
    expect(withdrawn.status).toBe("withdrawn");

    // 撤回后从公开列表排除，但详情占位保留且不泄露原文
    const feed = await listTopics(db, { tabSlug: "t11-tab" });
    expect(feed.items.some((i) => i.publicId === tWithdraw.publicId)).toBe(false);
    const tombstone = await getPublicTopicByPublicId(db, tWithdraw.publicId);
    expect(tombstone?.status).toBe("withdrawn");
    expect(tombstone?.bodyMarkdown).toBe("");

    // 2. 并发竞态测试：author 撤回 Topic 与 replier 同时发布 #1 回复，严格二选一成功
    const tRace = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t11-node",
      title: "[T11] 撤回与首评竞态测试",
      bodyMarkdown: "竞态测试正文",
    });

    const raceOutcomes = await Promise.allSettled([
      withdrawTopic(deps, {
        topicPublicId: tRace.publicId,
        actorAccountId: author.accountId,
      }),
      createReply(deps, {
        topicPublicId: tRace.publicId,
        authorAccountId: replier.accountId,
        authorTrustLevel: 1,
        bodyMarkdown: "抢先发第一条回复",
      }),
    ]);

    const fulfilledCount = raceOutcomes.filter((o) => o.status === "fulfilled").length;
    const rejectedCount = raceOutcomes.filter((o) => o.status === "rejected").length;
    expect(fulfilledCount).toBe(1);
    expect(rejectedCount).toBe(1);

    // 3. 超过 10 分钟窗口（即使无 Reply）禁止编辑/撤回
    clock.setNow(new Date("2026-06-01T01:00:00.000Z"));
    const tExpired = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t11-node",
      title: "[T11] 超时窗口测试主题",
      bodyMarkdown: "超时前原文",
    });
    clock.advanceBy(11 * 60 * 1000);

    await expect(
      editTopic(deps, {
        topicPublicId: tExpired.publicId,
        actorAccountId: author.accountId,
        actorTrustLevel: 1,
        bodyMarkdown: "超时修改尝试",
      })
    ).rejects.toMatchObject({ code: "EDIT_WINDOW_EXPIRED", status: 403 });

    await expect(
      withdrawTopic(deps, {
        topicPublicId: tExpired.publicId,
        actorAccountId: author.accountId,
      })
    ).rejects.toMatchObject({ code: "EDIT_WINDOW_EXPIRED", status: 403 });
  });

  it("Reply 10 分钟内即使已有后续楼层仍可编辑/撤回且楼层号不漂移；Append 上限 10 条 / 2000 字且不顶帖", async () => {
    const author = await createVerifiedMember("t11_u1");
    const other = await createVerifiedMember("t11_u2");
    const deps = makeDeps();

    const topic = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t11-node",
      title: "[T11] 楼层撤回与 Append 主题",
      bodyMarkdown: "主楼正文",
    });

    const r1 = await createReply(deps, {
      topicPublicId: topic.publicId,
      authorAccountId: other.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "第 1 楼原话",
    });
    const r2 = await createReply(deps, {
      topicPublicId: topic.publicId,
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "第 2 楼回应",
    });
    const activeBeforeLifecycle = r2.reply.createdAt;

    // 已有 #2 存在的情况下，#1 作者仍可在 10 分钟窗口内编辑和撤回 #1
    clock.advanceBy(4 * 60 * 1000);
    const r1Edited = await editReply(deps, {
      replyPublicId: r1.reply.publicId,
      actorAccountId: other.accountId,
      actorTrustLevel: 1,
      bodyMarkdown: "第 1 楼修订话语",
    });
    expect(r1Edited.floor).toBe(1);

    const r1Withdrawn = await withdrawReply(deps, {
      replyPublicId: r1.reply.publicId,
      actorAccountId: other.accountId,
    });
    expect(r1Withdrawn.status).toBe("withdrawn");
    expect(r1Withdrawn.floor).toBe(1);

    const repliesAfter = await listTopicReplies(db, { topicPublicId: topic.publicId });
    expect(repliesAfter.items.map((i) => ({ floor: i.floor, status: i.status }))).toEqual([
      { floor: 1, status: "withdrawn" },
      { floor: 2, status: "active" },
    ]);

    // Topic 超时窗口结束后，仍可追加最多 10 条 Append（单条 <= 2000 字，不更新 lastActiveAt）
    clock.advanceBy(15 * 60 * 1000);
    await expect(
      editReply(deps, {
        replyPublicId: r2.reply.publicId,
        actorAccountId: author.accountId,
        actorTrustLevel: 1,
        bodyMarkdown: "超时编辑 #2",
      })
    ).rejects.toMatchObject({ code: "EDIT_WINDOW_EXPIRED", status: 403 });

    await expect(
      createAppend(deps, {
        targetType: "topic",
        targetPublicId: topic.publicId,
        actorAccountId: author.accountId,
        actorTrustLevel: 1,
        bodyMarkdown: "x".repeat(2001),
      })
    ).rejects.toMatchObject({ code: "APPEND_LENGTH_EXCEEDED", status: 400 });

    for (let seq = 1; seq <= 10; seq++) {
      const ap = await createAppend(deps, {
        targetType: "topic",
        targetPublicId: topic.publicId,
        actorAccountId: author.accountId,
        actorTrustLevel: 1,
        bodyMarkdown: `第 ${seq} 条 Append 补充`,
      });
      expect(ap.seq).toBe(seq);
    }

    await expect(
      createAppend(deps, {
        targetType: "topic",
        targetPublicId: topic.publicId,
        actorAccountId: author.accountId,
        actorTrustLevel: 1,
        bodyMarkdown: "第 11 条超限",
      })
    ).rejects.toMatchObject({ code: "APPEND_LIMIT_REACHED", status: 409 });

    // 给 #2 Reply 也添加一条 Append
    const r2Append = await createAppend(deps, {
      targetType: "reply",
      targetPublicId: r2.reply.publicId,
      actorAccountId: author.accountId,
      actorTrustLevel: 1,
      bodyMarkdown: "回复附言补充",
    });
    expect(r2Append.seq).toBe(1);

    const finalTopic = await getPublicTopicByPublicId(db, topic.publicId);
    expect(finalTopic?.appends).toHaveLength(10);
    expect(finalTopic?.lastActiveAt).toBe(activeBeforeLifecycle);
  });
});
