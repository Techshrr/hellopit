import path from "node:path";
import { checkDatabaseHealth, closeSharedDatabase, getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { createLogger } from "@/shared/logger";
import { ShutdownCoordinator } from "@/shared/shutdown";
import { DockerComposeUpdateDriver } from "./driver";
import { processNextQueuedUpdateRun, recoverInterruptedUpdateRuns } from "./runner";

const logger = createLogger("updater-daemon");

async function startUpdaterDaemon(): Promise<void> {
  const env = getEnv();
  const shutdown = new ShutdownCoordinator();
  shutdown.register("postgres", () => closeSharedDatabase());

  const pgOk = await checkDatabaseHealth();
  if (!pgOk) {
    logger.error("Updater daemon startup PostgreSQL health check failed");
    await shutdown.shutdown("startup_failure");
    process.exit(1);
  }

  const db = getDb();
  const driver = new DockerComposeUpdateDriver({
    composeProjectName: process.env.UPDATER_COMPOSE_PROJECT ?? "hellopit",
    composeFilePath:
      process.env.UPDATER_COMPOSE_FILE ?? path.resolve(process.cwd(), "docker-compose.yml"),
    envFilePath: process.env.UPDATER_ENV_FILE ?? path.resolve(process.cwd(), ".env"),
    healthCheckUrl: process.env.UPDATER_HEALTH_URL ?? `${env.APP_URL}/api/health`,
    databaseUrl: env.DATABASE_URL,
  });

  const recoveredCount = await recoverInterruptedUpdateRuns({ db }, driver);
  if (recoveredCount > 0) {
    logger.warn("Recovered interrupted update runs on startup", { recoveredCount });
  }

  let running = false;
  const poll = async () => {
    if (running || shutdown.isShuttingDown()) return;
    running = true;
    try {
      const outcome = await processNextQueuedUpdateRun({ db }, driver);
      if (outcome.processed) {
        logger.info("Processed queued system update run", { ...outcome });
      }
    } catch (err) {
      logger.error("Updater poll cycle failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      running = false;
    }
  };

  logger.info("HelloPit isolated updater daemon started");

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      void poll();
    }, 3_000);

    shutdown.register("updater-poller", () => {
      clearInterval(timer);
      resolve();
    });

    shutdown.attachProcessSignals((code) => {
      process.exit(code);
    });
  });
}

startUpdaterDaemon().catch((err) => {
  logger.error("Updater daemon crashed unexpectedly", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
