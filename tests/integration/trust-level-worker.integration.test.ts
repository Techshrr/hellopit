import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createReply,
  createTopic,
  listTopics,
  recalculateActiveTopicHotScores,
  type DiscussionDeps,
} from "@/modules/discussion";
import { topics } from "@/modules/discussion/schema";
import {
  performDailyCheckin,
  runTrustLevelEvaluationBatch,
  toggleUpvote,
  TRUST_LEVEL_POLICY_CONFIG_KEY,
  type CreditPolicyConfig,
  type TrustLevelPolicyConfig,
} from "@/modules/engagement";
import {
  clearManualTrustLevelOverride,
  getAccountTrustLevelOverview,
  registerWithEmail,
  setManualTrustLevelOverride,
  verifyEmailWithToken,
} from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { seedTaxonomy } from "@/modules/taxonomy";
import {
  HOT_SCORE_RECALC_JOB_NAME,
  processIdempotentWorkerJob,
  TRUST_LEVEL_EVAL_JOB_NAME,
} from "@/worker/jobs";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { getSystemConfig, upsertSystemConfig } from "@/shared/config/system-config-store";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { systemConfigs } from "@/shared/db/system-schema";
import { createQueueClient, createWorkerRuntime } from "@/shared/queue";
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
  dailyCreditCap: 100,
  mutualUpvoteCooldownMinutes: 0,
};

const TEST_TL_POLICY: TrustLevelPolicyConfig = {
  levels: [
    { level: 1, minAccountAgeDays: 1, minActiveDays: 1, minCredit: 10, minContentCount: 1, maxViolations: 2 },
    { level: 3, minAccountAgeDays: 10, minActiveDays: 2, minCredit: 15, minContentCount: 2, maxViolations: 0 },
  ],
};

describe("T14 TL0–TL7 自动评估 Worker、手动覆盖保护与热门分重算真实 PG/Redis 测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-08-01T00:00:00.000Z"));
  const testQueueName = "t14-worker-test";
  let priorTlPolicy: TrustLevelPolicyConfig | null = null;

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-08-01T00:00:00.000Z"));
    await pool.query("DELETE FROM processed_jobs WHERE queue_name = $1", [testQueueName]);
    await pool.query(
      "DELETE FROM credit_ledger WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't14_%')"
    );
    await pool.query(
      "DELETE FROM daily_checkins WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't14_%')"
    );
    await pool.query(
      "DELETE FROM upvotes WHERE voter_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't14_%') OR target_author_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't14_%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[T14]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't14_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't14-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't14-%'");
    const keys = [
      ...(await redis.keys("*10.140.*")),
      ...(await redis.keys("*t14_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    priorTlPolicy = await getSystemConfig<TrustLevelPolicyConfig>(
      db,
      TRUST_LEVEL_POLICY_CONFIG_KEY
    );
  });

  beforeEach(async () => {
    await cleanup();
    await db
      .delete(systemConfigs)
      .where(eq(systemConfigs.key, TRUST_LEVEL_POLICY_CONFIG_KEY));
    await seedTaxonomy(db, {
      tabs: [{ slug: "t14-tab", name: "T14频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t14-tab", slug: "t14-node", name: "T14节点", sortOrder: 1 }],
    });
  });

  afterAll(async () => {
    await cleanup();
    if (priorTlPolicy !== null) {
      await upsertSystemConfig(db, TRUST_LEVEL_POLICY_CONFIG_KEY, priorTlPolicy);
    } else {
      await db
        .delete(systemConfigs)
        .where(eq(systemConfigs.key, TRUST_LEVEL_POLICY_CONFIG_KEY));
    }
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createVerifiedMember(username: string, createdAt = clock.now()) {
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
        remoteIp: "10.140.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db, clock }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ createdAt })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId };
  }

  it("策略未配置时跳过；手动覆盖期间严禁 Worker 覆写；解除覆盖后立即恢复自动评估", async () => {
    // 1. 策略未配置 -> 安全跳过
    const skippedRes = await runTrustLevelEvaluationBatch({ db, clock });
    expect(skippedRes).toEqual({
      skipped: true,
      reason: "POLICY_NOT_CONFIGURED",
      evaluatedCount: 0,
      updatedCount: 0,
      skippedManualOverrideCount: 0,
    });

    // 创建 12 天前注册的账号 A（自动规则可达 TL3）与账号 B（手动覆盖为 TL5）
    const created12DaysAgo = new Date(clock.now().getTime() - 12 * 24 * 3600 * 1000);
    const autoUser = await createVerifiedMember("t14_auto", created12DaysAgo);
    const overrideUser = await createVerifiedMember("t14_manual", created12DaysAgo);
    const voter = await createVerifiedMember("t14_voter", created12DaysAgo);

    // Day 1：签到 + 发帖 + 收赞
    await performDailyCheckin(
      { db, clock, creditPolicy: TEST_CREDIT_POLICY },
      { accountId: autoUser.accountId }
    );
    const t1 = await createTopic(makeDiscussionDeps(), {
      authorAccountId: autoUser.accountId,
      authorTrustLevel: 0,
      nodeSlug: "t14-node",
      title: "[T14] 自动升级主题一",
      bodyMarkdown: "内容一",
    });
    await toggleUpvote(
      { db, clock, creditPolicy: TEST_CREDIT_POLICY },
      {
        voterAccountId: voter.accountId,
        voterTrustLevel: 1,
        targetType: "topic",
        targetPublicId: t1.publicId,
      }
    );

    // Day 2：再签到 + 回复凑满 2 个活跃日、2 个内容与 >= 15 Credit
    clock.advanceBy(24 * 3600 * 1000);
    await performDailyCheckin(
      { db, clock, creditPolicy: TEST_CREDIT_POLICY },
      { accountId: autoUser.accountId }
    );
    await createReply(makeDiscussionDeps(), {
      topicPublicId: t1.publicId,
      authorAccountId: autoUser.accountId,
      authorTrustLevel: 0,
      bodyMarkdown: "自回复",
    });

    // 为 overrideUser 写入低活跃数据（自动规则仅 TL0），但管理员手动设为 TL5
    await setManualTrustLevelOverride(db, {
      accountId: overrideUser.accountId,
      targetLevel: 5,
      reason: "种子核心贡献者特批",
      now: clock.now(),
    });
    expect(
      (await getAccountTrustLevelOverview(db, overrideUser.accountId))?.effectiveLevel
    ).toBe(5);

    // 运行 Worker 自动评估：autoUser 升至 TL3，overrideUser 保持 TL5 绝不被覆写
    const summary1 = await runTrustLevelEvaluationBatch({
      db,
      clock,
      policy: TEST_TL_POLICY,
    });
    expect(summary1.skipped).toBe(false);
    expect(summary1.skippedManualOverrideCount).toBeGreaterThanOrEqual(1);
    expect(
      (await getAccountTrustLevelOverview(db, autoUser.accountId))?.effectiveLevel
    ).toBe(3);
    expect(
      (await getAccountTrustLevelOverview(db, overrideUser.accountId))?.effectiveLevel
    ).toBe(5);

    // 幂等重复运行一次，结果保持一致且 updatedCount = 0
    const summaryIdempotent = await runTrustLevelEvaluationBatch({
      db,
      clock,
      policy: TEST_TL_POLICY,
    });
    expect(summaryIdempotent.updatedCount).toBe(0);

    // 管理员为 overrideUser 补充到 TL1 指标后解除手动覆盖 -> 下次评估立即恢复按自动规则更新为 TL1（而非保留 TL5）
    await performDailyCheckin(
      { db, clock, creditPolicy: TEST_CREDIT_POLICY },
      { accountId: overrideUser.accountId }
    );
    await createTopic(makeDiscussionDeps(), {
      authorAccountId: overrideUser.accountId,
      authorTrustLevel: 5,
      nodeSlug: "t14-node",
      title: "[T14] 手动用户发帖",
      bodyMarkdown: "内容",
    });

    await clearManualTrustLevelOverride(db, {
      accountId: overrideUser.accountId,
      now: clock.now(),
    });
    await runTrustLevelEvaluationBatch({ db, clock, policy: TEST_TL_POLICY });
    const afterClear = await getAccountTrustLevelOverview(db, overrideUser.accountId);
    expect(afterClear?.manualOverride).toBe(false);
    expect(afterClear?.effectiveLevel).toBe(1);
  });

  it("BullMQ Worker 应支持定时任务失败重试、幂等防重复以及 Hot Score 持久化重算与排序", async () => {
    const author = await createVerifiedMember("t14_hot_author");
    const tNormal = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t14-node",
      title: "[T14] 正常高赞主题",
      bodyMarkdown: "normal",
    });
    const tSunk = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t14-node",
      title: "[T14] 同等高赞但已下沉主题",
      bodyMarkdown: "sunk",
    });

    await db
      .update(topics)
      .set({ upvoteCount: 10, replyCount: 5, isSunk: false })
      .where(eq(topics.publicId, tNormal.publicId));
    await db
      .update(topics)
      .set({ upvoteCount: 10, replyCount: 5, isSunk: true })
      .where(eq(topics.publicId, tSunk.publicId));

    // 通过真实 BullMQ 队列验证失败重试 + 幂等执行 Hot Score 与 TL 评估任务
    await upsertSystemConfig(
      db,
      TRUST_LEVEL_POLICY_CONFIG_KEY,
      TEST_TL_POLICY,
      "T14 BullMQ test policy"
    );

    const queue = createQueueClient<{ attemptTag?: string }>(testQueueName, {
      redisUrl,
    });
    await queue.obliterate();

    let attempts = 0;
    let executedHotRuns = 0;
    const worker = createWorkerRuntime<{ attemptTag?: string }>(
      testQueueName,
      async (job) => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("模拟瞬态数据库超时");
        }
        const res = await processIdempotentWorkerJob(
          db,
          testQueueName,
          job.id,
          job.name,
          undefined,
          { clock }
        );
        if (res.executed && job.name === HOT_SCORE_RECALC_JOB_NAME) {
          executedHotRuns += 1;
        }
        return res;
      },
      { redisUrl }
    );

    try {
      await queue.enqueue(
        HOT_SCORE_RECALC_JOB_NAME,
        {},
        { jobId: "t14-hot-once", attempts: 3, backoffDelayMs: 50 }
      );

      // 轮询等待第 2 次重试成功
      for (let i = 0; i < 40; i += 1) {
        if (executedHotRuns === 1) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(executedHotRuns).toBe(1);
      expect(attempts).toBe(2);

      // 重复使用同 jobKey 直接调用幂等处理器：不会重复执行
      const dup = await processIdempotentWorkerJob(
        db,
        testQueueName,
        "t14-hot-once",
        HOT_SCORE_RECALC_JOB_NAME,
        undefined,
        { clock }
      );
      expect(dup.executed).toBe(false);

      // 再执行一次 TL Worker 任务路径
      const tlJob = await processIdempotentWorkerJob(
        db,
        testQueueName,
        "t14-tl-once",
        TRUST_LEVEL_EVAL_JOB_NAME,
        undefined,
        { clock }
      );
      expect(tlJob.executed).toBe(true);

      // 直接验证重算函数与 hot 排序：正常高热帖必须在已下沉同赞帖之前
      await recalculateActiveTopicHotScores(db, { now: clock.now() });
      const hotFeed = await listTopics(db, { sort: "hot", nodeSlug: "t14-node" });
      expect(hotFeed.items.map((i) => i.publicId)).toEqual([
        tNormal.publicId,
        tSunk.publicId,
      ]);
    } finally {
      await worker.close();
      await queue.obliterate();
      await queue.close();
    }
  });
});
