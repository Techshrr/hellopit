import { createNotificationEmailDispatchPort } from "@/modules/notification";
import { createMailAdapter } from "@/shared/adapters";
import { checkDatabaseHealth, closeSharedDatabase, getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { createLogger } from "@/shared/logger";
import { dispatchPendingOutboxEvents } from "@/shared/outbox";
import { registerDefaultEmailDispatchFactory } from "@/shared/ports/email-dispatch";
import { createQueueClient, createWorkerRuntime, DEFAULT_QUEUE_NAME } from "@/shared/queue";
import { checkRedisHealth, closeSharedRedis } from "@/shared/redis";
import { ShutdownCoordinator } from "@/shared/shutdown";
import {
  TRADE_COMPLETION_TIMEOUT_JOB_NAME,
  TRADE_INACTIVITY_EXPIRE_JOB_NAME,
  TRADE_INTENT_EXPIRY_SCAN_JOB_NAME,
  TRADE_REVIEW_PUBLISH_JOB_NAME,
} from "@/modules/marketplace";
import {
  HOT_SCORE_RECALC_JOB_NAME,
  MEDIA_CLEANUP_JOB_NAME,
  PIN_EXPIRY_SCAN_JOB_NAME,
  processIdempotentWorkerJob,
  TRADE_AUTO_EXPIRE_JOB_NAME,
  TRUST_LEVEL_EVAL_JOB_NAME,
  UPDATE_CHECK_JOB_NAME,
} from "./jobs";

export {
  HOT_SCORE_RECALC_JOB_NAME,
  MEDIA_CLEANUP_JOB_NAME,
  PIN_EXPIRY_SCAN_JOB_NAME,
  TRADE_AUTO_EXPIRE_JOB_NAME,
  TRADE_COMPLETION_TIMEOUT_JOB_NAME,
  TRADE_INACTIVITY_EXPIRE_JOB_NAME,
  TRADE_INTENT_EXPIRY_SCAN_JOB_NAME,
  TRADE_REVIEW_PUBLISH_JOB_NAME,
  TRUST_LEVEL_EVAL_JOB_NAME,
};

const logger = createLogger("worker");

function getHourlyBucket(now: Date): string {
  return now.toISOString().slice(0, 13);
}

function getFiveMinuteBucket(now: Date): string {
  const hour = now.toISOString().slice(0, 13);
  const bucket = Math.floor(now.getUTCMinutes() / 5);
  return `${hour}-m${bucket}`;
}

function getQuarterHourBucket(now: Date): string {
  const hour = now.toISOString().slice(0, 13);
  const quarter = Math.floor(now.getUTCMinutes() / 15);
  return `${hour}-q${quarter}`;
}

async function startWorker(): Promise<void> {
  registerDefaultEmailDispatchFactory((ctx) =>
    createNotificationEmailDispatchPort({
      db: ctx.db,
      redis: ctx.redis,
      mailAdapter: ctx.mailAdapter,
      clock: ctx.clock,
      appUrl: ctx.appUrl,
    })
  );
  const env = getEnv();
  const workerMailAdapter = createMailAdapter(env);

  const shutdown = new ShutdownCoordinator();
  shutdown.register("redis", () => closeSharedRedis());
  shutdown.register("postgres", () => closeSharedDatabase());

  const [pgOk, redisOk] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(),
  ]);

  if (!pgOk || !redisOk) {
    logger.error("Worker startup dependency check failed", { pgOk, redisOk });
    await shutdown.shutdown("startup_failure");
    process.exit(1);
  }

  const db = getDb();
  const queueClient = createQueueClient<{
    eventId?: number;
    eventType?: string;
    payload?: Record<string, unknown>;
  }>(DEFAULT_QUEUE_NAME);
  shutdown.register("queue-client", () => queueClient.close());

  const workerRuntime = createWorkerRuntime<{
    eventId?: number;
    eventType?: string;
    payload?: Record<string, unknown>;
  }>(DEFAULT_QUEUE_NAME, async (job) => {
    const { executed, result } = await processIdempotentWorkerJob(
      db,
      DEFAULT_QUEUE_NAME,
      job.id,
      job.name,
      {
        eventType: job.data?.eventType,
        outboxEventId: job.data?.eventId,
        ...(job.data?.payload ?? {}),
      },
      {
        mailAdapter: workerMailAdapter,
        appUrl: env.APP_URL,
      }
    );

    logger.info("Completed background worker job", {
      jobId: job.id,
      jobName: job.name,
      executed,
      eventId: job.data?.eventId,
    });
    return result;
  });
  shutdown.register("bullmq-worker", () => workerRuntime.close());

  let dispatching = false;
  const pollOutbox = async () => {
    if (dispatching || shutdown.isShuttingDown()) {
      return;
    }
    dispatching = true;
    try {
      await dispatchPendingOutboxEvents(db, async (event) => {
        await queueClient.enqueue(
          event.eventType,
          {
            eventId: event.id,
            eventType: event.eventType,
            payload: event.payload,
          },
          {
            jobId: `outbox-${event.idempotencyKey}`,
            attempts: event.maxAttempts,
          }
        );
      });
    } catch (error) {
      logger.error("Outbox dispatcher cycle failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      dispatching = false;
    }
  };

  let scheduling = false;
  const schedulePeriodicJobs = async () => {
    if (scheduling || shutdown.isShuttingDown()) {
      return;
    }
    scheduling = true;
    try {
      const now = new Date();
      await queueClient.enqueue(
        TRUST_LEVEL_EVAL_JOB_NAME,
        { eventType: TRUST_LEVEL_EVAL_JOB_NAME },
        { jobId: `sched-tl-${getHourlyBucket(now)}` }
      );
      await queueClient.enqueue(
        HOT_SCORE_RECALC_JOB_NAME,
        { eventType: HOT_SCORE_RECALC_JOB_NAME },
        { jobId: `sched-hot-${getQuarterHourBucket(now)}` }
      );
      await queueClient.enqueue(
        TRADE_AUTO_EXPIRE_JOB_NAME,
        { eventType: TRADE_AUTO_EXPIRE_JOB_NAME },
        { jobId: `sched-trade-expire-${getHourlyBucket(now)}` }
      );
      await queueClient.enqueue(
        TRADE_INTENT_EXPIRY_SCAN_JOB_NAME,
        { eventType: TRADE_INTENT_EXPIRY_SCAN_JOB_NAME },
        { jobId: `sched-intent-expire-${getQuarterHourBucket(now)}` }
      );
      await queueClient.enqueue(
        TRADE_COMPLETION_TIMEOUT_JOB_NAME,
        { eventType: TRADE_COMPLETION_TIMEOUT_JOB_NAME },
        { jobId: `sched-completion-timeout-${getQuarterHourBucket(now)}` }
      );
      await queueClient.enqueue(
        TRADE_INACTIVITY_EXPIRE_JOB_NAME,
        { eventType: TRADE_INACTIVITY_EXPIRE_JOB_NAME },
        { jobId: `sched-tx-inactivity-${getHourlyBucket(now)}` }
      );
      await queueClient.enqueue(
        TRADE_REVIEW_PUBLISH_JOB_NAME,
        { eventType: TRADE_REVIEW_PUBLISH_JOB_NAME },
        { jobId: `sched-review-publish-${getQuarterHourBucket(now)}` }
      );
      await queueClient.enqueue(
        UPDATE_CHECK_JOB_NAME,
        { eventType: UPDATE_CHECK_JOB_NAME },
        { jobId: `sched-update-check-${getHourlyBucket(now)}` }
      );
      await queueClient.enqueue(
        PIN_EXPIRY_SCAN_JOB_NAME,
        { eventType: PIN_EXPIRY_SCAN_JOB_NAME },
        { jobId: `sched-pin-expire-${getFiveMinuteBucket(now)}` }
      );
    } catch (error) {
      logger.error("Periodic job scheduling failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      scheduling = false;
    }
  };

  logger.info("HelloPit Worker started with BullMQ queue, Outbox, and TL/HotScore scheduler");

  await new Promise<void>((resolve) => {
    const outboxTimer = setInterval(() => {
      void pollOutbox();
    }, 2_000);
    const periodicTimer = setInterval(() => {
      void schedulePeriodicJobs();
    }, 60_000);

    shutdown.register("outbox-poller", () => {
      clearInterval(outboxTimer);
      clearInterval(periodicTimer);
      resolve();
    });

    shutdown.attachProcessSignals((code) => {
      process.exit(code);
    });
  });
}

startWorker().catch((error) => {
  logger.error("Worker crashed unexpectedly", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
