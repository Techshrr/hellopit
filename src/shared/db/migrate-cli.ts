import { createPool } from "./index";
import { runMigrationsWithLock } from "./migrate";
import { createLogger } from "../logger";

const logger = createLogger("db-migrate-cli");

async function main(): Promise<void> {
  const pool = createPool();
  try {
    await runMigrationsWithLock(pool);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  logger.error("Migration CLI failed", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
