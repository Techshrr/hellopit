import { cleanupOrphanMediaAssets, getMediaDeps } from "@/modules/media";
import { checkDatabaseHealth, closeSharedDatabase, getDb } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { dispatchPendingOutboxEvents, runWithJobIdempotency } from "@/shared/outbox";
import { createQueueClient, createWorkerRuntime, DEFAULT_QUEUE_NAME } from "@/shared/queue";
import { checkRedisHealth, closeSharedRedis } from "@/shared/redis";
import { ShutdownCoordinator } from "@/shared/shutdown";

export const MEDIA_CLEANUP_JOB_NAME = "media.cleanup_orphans";

const logger = createLogger("worker");

async function startWorker(): Promise<void> {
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
    eventId: number;
    eventType: string;
    payload: Record<string, unknown>;
  }>(DEFAULT_QUEUE_NAME);
  shutdown.register("queue-client", () => queueClient.close());

  const workerRuntime = createWorkerRuntime<{
    eventId?: number;
    eventType?: string;
    payload?: Record<string, unknown>;
  }>(DEFAULT_QUEUE_NAME, async (job) => {
    const jobKey = `${DEFAULT_QUEUE_NAME}:${job.id ?? job.name}`;
    return runWithJobIdempotency(db, jobKey, DEFAULT_QUEUE_NAME, async () => {
      if (job.name === MEDIA_CLEANUP_JOB_NAME || job.data?.eventType === MEDIA_CLEANUP_JOB_NAME) {
        const mediaDeps = getMediaDeps();
        const summary = await cleanupOrphanMediaAssets(mediaDeps);
        logger.info("Completed orphan media cleanup job", {
          jobId: job.id,
          ...summary,
        });
        return summary;
      }

      logger.info("Processed background job", {
        jobId: job.id,
        jobName: job.name,
        eventId: job.data?.eventId,
      });
      return { ok: true };
    });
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

  logger.info("HelloPit Worker started with BullMQ queue and Outbox dispatcher");

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      void pollOutbox();
    }, 2_000);

    shutdown.register("outbox-poller", () => {
      clearInterval(timer);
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
