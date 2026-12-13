import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import { createLogger } from "../logger";

const logger = createLogger("db-migrate");

// 固定咨询锁键，避免多副本同时启动迁移竞争
export const MIGRATION_ADVISORY_LOCK_ID = 88420191;

export async function runMigrationsWithLock(
  pool: Pool,
  migrationsFolder: string = path.resolve(process.cwd(), "drizzle")
): Promise<void> {
  const client = await pool.connect();
  try {
    logger.info("Acquiring PostgreSQL migration advisory lock", {
      lockId: MIGRATION_ADVISORY_LOCK_ID,
    });
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_ADVISORY_LOCK_ID]);

    const db = drizzle(client);
    await migrate(db, { migrationsFolder });

    logger.info("Database migrations completed successfully", { migrationsFolder });
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_ADVISORY_LOCK_ID]);
    } catch (unlockError) {
      logger.warn("Failed to release migration advisory lock explicitly", {
        error: unlockError instanceof Error ? unlockError.message : String(unlockError),
      });
    } finally {
      client.release();
    }
  }
}
