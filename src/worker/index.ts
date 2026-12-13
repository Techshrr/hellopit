import { checkDatabaseHealth, closeSharedDatabase } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { checkRedisHealth, closeSharedRedis } from "@/shared/redis";
import { ShutdownCoordinator } from "@/shared/shutdown";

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

  logger.info("HelloPit Worker started and ready (base runtime)");

  await new Promise<void>((resolve) => {
    const keepAlive = setInterval(() => {
      // T02 将在此挂载 Redis 队列消费者与 Outbox 定时轮询
    }, 60_000);

    shutdown.register("worker-loop", () => {
      clearInterval(keepAlive);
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
