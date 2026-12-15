import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import {
  dispatchPendingOutboxEvents,
  enqueueOutboxEvent,
  listDeadLetterOutboxEvents,
  runWithJobIdempotency,
} from "@/shared/outbox";
import { createPubSubClient } from "@/shared/pubsub";
import { createQueueClient, createWorkerRuntime } from "@/shared/queue";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

async function waitForCondition(
  predicate: () => Promise<boolean> | boolean,
  timeoutMs: number = 10_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe("T02 Worker 队列、Outbox 可靠投递与 Pub/Sub 真实集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const testPrefix = `hellopit:test:t02:${Date.now()}`;

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await pool.query("TRUNCATE TABLE outbox_events, processed_jobs RESTART IDENTITY");
  });

  afterAll(async () => {
    await pool.query("TRUNCATE TABLE outbox_events, processed_jobs RESTART IDENTITY");
    await pool.end();
  });

  it("BullMQ Worker 应支持失败指数退避重试并在第 3 次成功", async () => {
    const queueName = "t02-retry";
    const queue = createQueueClient<{ value: number }>(queueName, {
      redisUrl,
      prefix: testPrefix,
    });

    let attempts = 0;
    let completedValue: number | null = null;

    const worker = createWorkerRuntime<{ value: number }>(
      queueName,
      async (job) => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error(`Transient error #${attempts}`);
        }
        completedValue = job.data.value;
        return { ok: true };
      },
      { redisUrl, prefix: testPrefix }
    );

    try {
      await queue.enqueue("retryable", { value: 99 }, { attempts: 3, backoffDelayMs: 50 });
      await waitForCondition(() => completedValue === 99);
      expect(attempts).toBe(3);
    } finally {
      await worker.close();
      await queue.obliterate();
      await queue.close();
    }
  });

  it("BullMQ 超出最大重试次数应进入 failed 死信队列可观测", async () => {
    const queueName = "t02-dlq";
    const queue = createQueueClient<{ tag: string }>(queueName, {
      redisUrl,
      prefix: testPrefix,
    });

    const worker = createWorkerRuntime<{ tag: string }>(
      queueName,
      async () => {
        throw new Error("Permanent failure");
      },
      { redisUrl, prefix: testPrefix }
    );

    try {
      await queue.enqueue("always-fail", { tag: "bad" }, { attempts: 2, backoffDelayMs: 30 });
      await waitForCondition(async () => {
        const failed = await queue.listFailedJobs();
        return failed.length === 1;
      });
      const failed = await queue.listFailedJobs();
      expect(failed[0]?.failedReason).toContain("Permanent failure");
      expect(failed[0]?.attemptsMade).toBe(2);
    } finally {
      await worker.close();
      await queue.obliterate();
      await queue.close();
    }
  });

  it("重复入队同 jobId 与 runWithJobIdempotency 应防止重复执行副作用且支持失败回滚重试", async () => {
    const queueName = "t02-idempotency";
    const queue = createQueueClient<{ bizKey: string }>(queueName, {
      redisUrl,
      prefix: testPrefix,
    });

    let executionCount = 0;
    let processedJobsCount = 0;

    const worker = createWorkerRuntime<{ bizKey: string }>(
      queueName,
      async (job) => {
        executionCount += 1;
        await runWithJobIdempotency(db, job.data.bizKey, queueName, async () => {
          processedJobsCount += 1;
        });
      },
      { redisUrl, prefix: testPrefix }
    );

    try {
      // 1) BullMQ 同 jobId 重复入队去重
      await queue.enqueue("idem-job", { bizKey: "biz-1" }, { jobId: "fixed-job-1" });
      await queue.enqueue("idem-job", { bizKey: "biz-1" }, { jobId: "fixed-job-1" });
      await waitForCondition(() => processedJobsCount === 1);
      await new Promise((r) => setTimeout(r, 150));
      expect(executionCount).toBe(1);

      // 2) 不同 jobId 但同一业务幂等键：BullMQ 会调度，但 PG 强幂等拦截副作用
      await queue.enqueue("idem-job", { bizKey: "biz-1" }, { jobId: "fixed-job-2" });
      await waitForCondition(() => executionCount === 2);
      expect(processedJobsCount).toBe(1);

      // 3) 首次执行抛错回滚幂等锁，后续重试应能正常执行
      let flakyTries = 0;
      await expect(
        runWithJobIdempotency(db, "biz-flaky", queueName, async () => {
          flakyTries += 1;
          throw new Error("DB error midway");
        })
      ).rejects.toThrow("DB error midway");

      const retryRes = await runWithJobIdempotency(db, "biz-flaky", queueName, async () => {
        flakyTries += 1;
        return "recovered";
      });
      expect(retryRes).toEqual({ executed: true, result: "recovered" });
      expect(flakyTries).toBe(2);
    } finally {
      await worker.close();
      await queue.obliterate();
      await queue.close();
    }
  });

  it("Worker.close() 应优雅等待正在执行的在途任务完成后再退出", async () => {
    const queueName = "t02-graceful";
    const queue = createQueueClient<{ step: string }>(queueName, {
      redisUrl,
      prefix: testPrefix,
    });

    let started = false;
    let finished = false;

    const worker = createWorkerRuntime<{ step: string }>(
      queueName,
      async () => {
        started = true;
        await new Promise((r) => setTimeout(r, 350));
        finished = true;
      },
      { redisUrl, prefix: testPrefix }
    );

    try {
      await queue.enqueue("slow-job", { step: "in-flight" });
      await waitForCondition(() => started);
      await worker.close();
      expect(finished).toBe(true);
    } finally {
      await queue.obliterate();
      await queue.close();
    }
  });

  it("Outbox 应支持事务幂等写入、退避重试与超限进入 dead_letter", async () => {
    const clock = new FakeClock(new Date("2026-02-01T00:00:00.000Z"));

    const first = await enqueueOutboxEvent(db, {
      eventType: "mail.verify",
      idempotencyKey: "verify:user:1",
      payload: { userId: 1 },
      maxAttempts: 2,
      clock,
    });
    const dup = await enqueueOutboxEvent(db, {
      eventType: "mail.verify",
      idempotencyKey: "verify:user:1",
      payload: { userId: 1 },
      maxAttempts: 2,
      clock,
    });

    expect(first.inserted).toBe(true);
    expect(dup.inserted).toBe(false);

    // 第一次派发失败，触发退避重试（baseBackoffMs = 5000）
    const s1 = await dispatchPendingOutboxEvents(
      db,
      async () => {
        throw new Error("Downstream down");
      },
      { baseBackoffMs: 5000, clock }
    );
    expect(s1).toEqual({ claimed: 1, dispatched: 0, retried: 1, deadLettered: 0 });

    // 未到退避时间，不应被抢占
    clock.advanceBy(2000);
    const s2 = await dispatchPendingOutboxEvents(db, async () => {}, { clock });
    expect(s2.claimed).toBe(0);

    // 到期后第二次仍失败，达到 maxAttempts=2，进入 dead_letter
    clock.advanceBy(4000);
    const s3 = await dispatchPendingOutboxEvents(
      db,
      async () => {
        throw new Error("Still down");
      },
      { baseBackoffMs: 5000, clock }
    );
    expect(s3).toEqual({ claimed: 1, dispatched: 0, retried: 0, deadLettered: 1 });

    const deadLetters = await listDeadLetterOutboxEvents(db);
    expect(deadLetters).toHaveLength(1);
    expect(deadLetters[0]?.idempotencyKey).toBe("verify:user:1");
    expect(deadLetters[0]?.lastError).toBe("Still down");

    // 正常事件派发成功
    await enqueueOutboxEvent(db, {
      eventType: "mail.welcome",
      idempotencyKey: "welcome:user:1",
      payload: { userId: 1 },
      clock,
    });
    const delivered: string[] = [];
    const s4 = await dispatchPendingOutboxEvents(
      db,
      async (evt) => {
        delivered.push(evt.eventType);
      },
      { clock }
    );
    expect(s4.dispatched).toBe(1);
    expect(delivered).toEqual(["mail.welcome"]);
  });

  it("Redis Pub/Sub 应实现瞬时扇出收发并在取消订阅后停止投递", async () => {
    const pubsub = createPubSubClient(redisUrl);
    const channel = `${testPrefix}:fanout`;
    const received: string[] = [];

    const unsubscribe = await pubsub.subscribe(channel, (msg) => {
      received.push(msg);
    });

    try {
      await pubsub.publish(channel, { type: "ping", n: 1 });
      await waitForCondition(() => received.length === 1);
      expect(JSON.parse(received[0] ?? "{}")).toEqual({ type: "ping", n: 1 });

      await unsubscribe();
      await pubsub.publish(channel, { type: "ping", n: 2 });
      await new Promise((r) => setTimeout(r, 100));
      expect(received).toHaveLength(1);
    } finally {
      await pubsub.close();
    }
  });

  it("BullMQ enqueue 应对包含冒号的 Outbox 幂等键执行无损转义且真实消费成功", async () => {
    const queueName = "t02-colon-jobid";
    const queue = createQueueClient<{ key: string }>(queueName, {
      redisUrl,
      prefix: testPrefix,
    });
    const processed: string[] = [];

    const worker = createWorkerRuntime<{ key: string }>(
      queueName,
      async (job) => {
        processed.push(job.data.key);
        return { jobId: job.id };
      },
      { redisUrl, prefix: testPrefix }
    );

    const sampleKeys = [
      "outbox-reply_notify:e2o2z22c63ho",
      "outbox-upvote_notify:2",
      "outbox-trade_topic:a:b:c",
      "outbox-reply_notify_e2o2z22c63ho",
    ];

    try {
      for (const key of sampleKeys) {
        await queue.enqueue("notification.test", { key }, { jobId: key });
      }
      await waitForCondition(() => processed.length === sampleKeys.length);
      expect(processed.sort()).toEqual([...sampleKeys].sort());
    } finally {
      await worker.close();
      await queue.obliterate();
      await queue.close();
    }
  });
});
