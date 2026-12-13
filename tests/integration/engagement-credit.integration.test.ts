import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createReply, createTopic, type DiscussionDeps } from "@/modules/discussion";
import {
  getAccountCreditSummary,
  listViewerUpvotedTargets,
  performDailyCheckin,
  toggleUpvote,
  type CreditPolicyConfig,
  type EngagementDeps,
} from "@/modules/engagement";
import { creditLedger, dailyCheckins, upvotes } from "@/modules/engagement/schema";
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

const TEST_POLICY: CreditPolicyConfig = {
  checkinPoints: 10,
  topicUpvotePoints: 5,
  replyUpvotePoints: 3,
  dailyCreditCap: 20,
  mutualUpvoteCooldownMinutes: 1440,
};

describe("T12 Upvote、追加式 Credit Ledger、每日签到与并发幂等集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-07-01T08:00:00.000Z"));

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  const makeEngagementDeps = (
    policy: CreditPolicyConfig | null = TEST_POLICY
  ): EngagementDeps => ({
    db,
    clock,
    creditPolicy: policy,
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-07-01T08:00:00.000Z"));
    await pool.query(
      "DELETE FROM credit_ledger WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't12_%')"
    );
    await pool.query(
      "DELETE FROM daily_checkins WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't12_%')"
    );
    await pool.query(
      "DELETE FROM upvotes WHERE voter_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't12_%') OR target_author_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't12_%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[T12]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't12_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't12-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't12-%'");
    const keys = [
      ...(await redis.keys("*10.120.*")),
      ...(await redis.keys("*t12_*")),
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
      tabs: [{ slug: "t12-tab", name: "T12频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t12-tab", slug: "t12-node", name: "T12节点", sortOrder: 1 }],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createVerifiedMember(username: string, trustLevel = 1) {
    const identityDeps = {
      db,
      redis,
      mailAdapter,
      turnstileAdapter,
      clock,
      appUrl: "http://127.0.0.1:3000",
    };
    const reg = await registerWithEmail(identityDeps, {
      email: `${username}@example.com`,
      username,
      password: "Password123!",
      turnstileToken: "ok",
      remoteIp: "10.120.0.1",
    });
    const lastMail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1];
    await verifyEmailWithToken({ db, clock }, { token: extractToken(lastMail?.text ?? "") });
    const [acc] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.publicId, reg.user.publicId));
    if (!acc) throw new Error("Account missing");
    if (trustLevel !== 0) {
      await db
        .update(accounts)
        .set({ trustLevel })
        .where(eq(accounts.id, acc.id));
    }
    return { ...acc, trustLevel };
  }

  it("应阻止自赞、支持 TL0 无积分点赞、支持赞同与取消的账本对称冲正", async () => {
    const author = await createVerifiedMember("t12_author", 1);
    const tl0Voter = await createVerifiedMember("t12_tl0", 0);
    const tl1Voter = await createVerifiedMember("t12_tl1", 1);

    const topic = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.id,
      authorTrustLevel: 1,
      nodeSlug: "t12-node",
      title: "[T12] 测试主题",
      bodyMarkdown: "测试正文内容",
    });

    await expect(
      toggleUpvote(makeEngagementDeps(), {
        voterAccountId: author.id,
        voterTrustLevel: 1,
        targetType: "topic",
        targetPublicId: topic.publicId,
      })
    ).rejects.toMatchObject({ code: "SELF_UPVOTE_FORBIDDEN", status: 403 });

    // TL0 点赞：增加赞同数但不产出 Credit
    const tl0Up = await toggleUpvote(makeEngagementDeps(), {
      voterAccountId: tl0Voter.id,
      voterTrustLevel: 0,
      targetType: "topic",
      targetPublicId: topic.publicId,
    });
    expect(tl0Up).toEqual({ upvoted: true, upvoteCount: 1, creditDelta: 0 });
    expect((await getAccountCreditSummary(db, author.id)).entries).toHaveLength(0);

    // TL1 点赞 -> +5 Credit；再次点击取消 -> 冲正 -5 Credit，净余额为 0 且保留 2 条不可变流水
    const tl1Up = await toggleUpvote(makeEngagementDeps(), {
      voterAccountId: tl1Voter.id,
      voterTrustLevel: 1,
      targetType: "topic",
      targetPublicId: topic.publicId,
    });
    expect(tl1Up).toEqual({ upvoted: true, upvoteCount: 2, creditDelta: 5 });

    const viewerStatus = await listViewerUpvotedTargets(db, tl1Voter.id, {
      topicPublicId: topic.publicId,
      replyPublicIds: [],
    });
    expect(viewerStatus).toEqual({ topicUpvoted: true, upvotedReplyPublicIds: [] });

    const tl1Down = await toggleUpvote(makeEngagementDeps(), {
      voterAccountId: tl1Voter.id,
      voterTrustLevel: 1,
      targetType: "topic",
      targetPublicId: topic.publicId,
    });
    expect(tl1Down).toEqual({ upvoted: false, upvoteCount: 1, creditDelta: -5 });

    const summary = await getAccountCreditSummary(db, author.id);
    expect(summary.totalCredit).toBe(0);
    expect(summary.entries).toHaveLength(2);
    expect(summary.entries.map((e) => e.delta)).toEqual([-5, 5]);
    expect(summary.entries.map((e) => e.reason)).toEqual([
      "upvote_reversed",
      "upvote_received",
    ]);
  });

  it("应强制互赞冷却与每日 Credit 上限，并在未配置策略时拒绝签到", async () => {
    const u1 = await createVerifiedMember("t12_m1", 1);
    const u2 = await createVerifiedMember("t12_m2", 1);

    await expect(
      performDailyCheckin(makeEngagementDeps(null), { accountId: u1.id })
    ).rejects.toMatchObject({ code: "CREDIT_POLICY_NOT_CONFIGURED", status: 503 });

    const t1 = await createTopic(makeDiscussionDeps(), {
      authorAccountId: u1.id,
      authorTrustLevel: 1,
      nodeSlug: "t12-node",
      title: "[T12] u1 主题",
      bodyMarkdown: "u1 body",
    });
    const t2 = await createTopic(makeDiscussionDeps(), {
      authorAccountId: u2.id,
      authorTrustLevel: 1,
      nodeSlug: "t12-node",
      title: "[T12] u2 主题",
      bodyMarkdown: "u2 body",
    });

    // u2 赞 u1 -> u1 得 +5
    const r1 = await toggleUpvote(makeEngagementDeps(), {
      voterAccountId: u2.id,
      voterTrustLevel: 1,
      targetType: "topic",
      targetPublicId: t1.publicId,
    });
    expect(r1.creditDelta).toBe(5);

    // 冷却期内 u1 回赞 u2 -> 赞同数 +1，但防刷冷却拦截导致 creditDelta = 0
    const r2 = await toggleUpvote(makeEngagementDeps(), {
      voterAccountId: u1.id,
      voterTrustLevel: 1,
      targetType: "topic",
      targetPublicId: t2.publicId,
    });
    expect(r2).toEqual({ upvoted: true, upvoteCount: 1, creditDelta: 0 });

    // 验证每日上限 dailyCreditCap = 20（每次主题点赞 +5）
    const tightCapPolicy: CreditPolicyConfig = {
      checkinPoints: 10,
      topicUpvotePoints: 8,
      replyUpvotePoints: 3,
      dailyCreditCap: 10,
      mutualUpvoteCooldownMinutes: 0,
    };
    const v1 = await createVerifiedMember("t12_v1", 1);
    const v2 = await createVerifiedMember("t12_v2", 1);

    const capTopic = await createTopic(makeDiscussionDeps(), {
      authorAccountId: u2.id,
      authorTrustLevel: 1,
      nodeSlug: "t12-node",
      title: "[T12] 上限主题",
      bodyMarkdown: "cap body",
    });

    const first = await toggleUpvote(makeEngagementDeps(tightCapPolicy), {
      voterAccountId: v1.id,
      voterTrustLevel: 1,
      targetType: "topic",
      targetPublicId: capTopic.publicId,
    });
    expect(first.creditDelta).toBe(8);

    const second = await toggleUpvote(makeEngagementDeps(tightCapPolicy), {
      voterAccountId: v2.id,
      voterTrustLevel: 1,
      targetType: "topic",
      targetPublicId: capTopic.publicId,
    });
    expect(second.creditDelta).toBe(2);
    expect((await getAccountCreditSummary(db, u2.id)).totalCredit).toBe(10);
  });

  it("并发签到与并发点赞切换应保持严格幂等与计分一致", async () => {
    const author = await createVerifiedMember("t12_conc_author", 1);
    const voter = await createVerifiedMember("t12_conc_voter", 1);

    const checkinResults = await Promise.all(
      Array.from({ length: 8 }, () =>
        performDailyCheckin(makeEngagementDeps(), { accountId: voter.id })
      )
    );
    const winners = checkinResults.filter((r) => r.checkedIn);
    const already = checkinResults.filter((r) => r.alreadyCheckedIn);
    expect(winners).toHaveLength(1);
    expect(winners[0]?.creditAwarded).toBe(10);
    expect(already).toHaveLength(7);

    const checkinRows = await db
      .select()
      .from(dailyCheckins)
      .where(eq(dailyCheckins.accountId, voter.id));
    expect(checkinRows).toHaveLength(1);
    expect((await getAccountCreditSummary(db, voter.id)).totalCredit).toBe(10);

    const topic = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.id,
      authorTrustLevel: 1,
      nodeSlug: "t12-node",
      title: "[T12] 并发点赞测试",
      bodyMarkdown: "并发测试正文",
    });
    const replyRes = await createReply(makeDiscussionDeps(), {
      topicPublicId: topic.publicId,
      authorAccountId: author.id,
      authorTrustLevel: 1,
      bodyMarkdown: "并发回复",
    });

    // 7 次并发切换同一 (voter, reply)，最终应有 1 条点赞、upvoteCount = 1、totalCredit = 3
    await Promise.all(
      Array.from({ length: 7 }, () =>
        toggleUpvote(makeEngagementDeps(), {
          voterAccountId: voter.id,
          voterTrustLevel: 1,
          targetType: "reply",
          targetPublicId: replyRes.reply.publicId,
        })
      )
    );

    const upvoteRows = await db
      .select()
      .from(upvotes)
      .where(eq(upvotes.voterAccountId, voter.id));
    expect(upvoteRows).toHaveLength(1);

    const ledgerRows = await db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.accountId, author.id));
    expect(ledgerRows).toHaveLength(7);
    expect((await getAccountCreditSummary(db, author.id)).totalCredit).toBe(3);
  });
});
