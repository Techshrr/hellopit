import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createReply,
  createTopic,
  expireInactiveTradeTopics,
  getPublicTopicByPublicId,
  listTopics,
  type DiscussionDeps,
} from "@/modules/discussion";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { searchPublicContent } from "@/modules/search";
import { seedTaxonomy } from "@/modules/taxonomy";
import {
  processIdempotentWorkerJob,
  TRADE_AUTO_EXPIRE_JOB_NAME,
} from "@/worker/jobs";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createQueueClient, createWorkerRuntime } from "@/shared/queue";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing");
  return decodeURIComponent(m[1]);
}

describe("T17 Trade Topic 30 天自动过期 Worker、交易筛选与搜索零泄露测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-10-01T00:00:00.000Z"));
  const testQueueName = "t17-worker-test";

  const makeDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-10-01T00:00:00.000Z"));
    await pool.query("DELETE FROM processed_jobs WHERE queue_name = $1", [testQueueName]);
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 't17-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[T17]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't17_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't17-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't17-%'");
    const keys = [
      ...(await redis.keys("*10.170.*")),
      ...(await redis.keys("*t17_*")),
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
      tabs: [{ slug: "t17-tab", name: "T17频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "t17-tab",
          slug: "t17-trade",
          name: "T17交易市场",
          isTradeEnabled: true,
          sortOrder: 1,
        },
      ],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createVerifiedMember(username: string, trustLevel: number) {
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
        remoteIp: "10.170.0.1",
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

  it("30 天无新回复经 BullMQ Worker 幂等转为 Expired，新回复豁免，且联系方式零检索泄露", async () => {
    const seller = await createVerifiedMember("t17_seller", 3);
    const buyer = await createVerifiedMember("t17_buyer", 1);
    const deps = makeDeps();

    const secretWechat = "T17_SECRET_WECHAT_8877";
    const tInactive = await createTopic(deps, {
      authorAccountId: seller.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t17-trade",
      title: "[T17] 出售机械键盘",
      bodyMarkdown: "青轴 87 键成色九九新。",
      trade: {
        tradeKind: "sell",
        priceAmount: "260.00",
        currency: "CNY",
        contactInfo: secretWechat,
        contactVisibility: "tl1",
      },
    });

    const tFreshReplied = await createTopic(deps, {
      authorAccountId: seller.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t17-trade",
      title: "[T17] 求购 NAS 硬盘",
      bodyMarkdown: "需要 16TB 企业盘。",
      trade: {
        tradeKind: "buy",
      },
    });

    // Day 15：tFreshReplied 收到新回复，应重置过期计时
    clock.advanceBy(15 * 24 * 3600 * 1000);
    await createReply(deps, {
      topicPublicId: tFreshReplied.publicId,
      authorAccountId: buyer.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "我有一块闲置西数硬盘。",
    });

    // 搜索负向测试：搜联系方式密钥字符串绝不命中；搜正文正常命中但摘要绝不含联系方式
    expect((await searchPublicContent({ db }, { q: secretWechat })).total).toBe(0);
    const keyboardSearch = await searchPublicContent(
      { db },
      { q: "机械键盘", topicType: "trade", tradeKind: "sell", tradeStatus: "Active" }
    );
    expect(keyboardSearch.items.map((i) => i.topicPublicId)).toEqual([tInactive.publicId]);
    expect(keyboardSearch.items[0]?.excerpt).not.toContain(secretWechat);

    // Day 31：BullMQ Worker 执行过期任务（含一次模拟瞬态失败重试 + 幂等检验）
    clock.advanceBy(16 * 24 * 3600 * 1000);
    const queue = createQueueClient(testQueueName, { redisUrl });
    await queue.obliterate();

    let attempts = 0;
    let done = false;
    const worker = createWorkerRuntime(
      testQueueName,
      async (job) => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("模拟 Worker 瞬态故障");
        }
        const out = await processIdempotentWorkerJob(
          db,
          testQueueName,
          job.id,
          job.name,
          undefined,
          { clock }
        );
        done = true;
        return out;
      },
      { redisUrl }
    );

    try {
      await queue.enqueue(
        TRADE_AUTO_EXPIRE_JOB_NAME,
        {},
        { jobId: "t17-expire-once", attempts: 3, backoffDelayMs: 40 }
      );
      for (let i = 0; i < 40; i += 1) {
        if (done) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(done).toBe(true);
      expect(attempts).toBe(2);

      // 验证状态：tInactive 已自动变为 Expired，tFreshReplied 仍保持 Active
      const expiredView = await getPublicTopicByPublicId(db, tInactive.publicId, null);
      expect(expiredView?.trade?.tradeStatus).toBe("Expired");
      expect(expiredView?.lastActiveAt).toBe(tInactive.lastActiveAt);

      const activeView = await getPublicTopicByPublicId(db, tFreshReplied.publicId, null);
      expect(activeView?.trade?.tradeStatus).toBe("Active");

      // 重复调用严格幂等
      const rerun = await expireInactiveTradeTopics(db, { now: clock.now() });
      expect(rerun.expiredCount).toBe(0);

      // 列表与搜索筛选验证
      const expiredList = await listTopics(db, {
        nodeSlug: "t17-trade",
        tradeKind: "sell",
        tradeStatus: "Expired",
      });
      expect(expiredList.items.map((i) => i.publicId)).toEqual([tInactive.publicId]);

      const searchExpired = await searchPublicContent(
        { db },
        { q: "机械键盘", tradeKind: "sell", tradeStatus: "Expired" }
      );
      expect(searchExpired.items.map((i) => i.topicPublicId)).toEqual([
        tInactive.publicId,
      ]);
    } finally {
      await worker.close();
      await queue.obliterate();
      await queue.close();
    }
  });
});
