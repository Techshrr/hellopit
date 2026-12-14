import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import { createLogger } from "../logger";
import {
  DEFAULT_ONLINE_MIGRATIONS,
  runOnlineMigrations,
  type OnlineMigrationHooks,
  type OnlineMigrationStep,
  type OnlineMigrationStepOutcome,
} from "./online-migrations";

const logger = createLogger("db-migrate");

// 固定咨询锁键，避免多副本（Web / Worker）同时启动迁移产生竞争
export const MIGRATION_ADVISORY_LOCK_ID = 88420191;

export interface MigrationRunnerOptions {
  migrationsFolder?: string;
  lockTimeoutMs?: number;
  advisoryLockWaitTimeoutMs?: number;
  onlineMigrations?: readonly OnlineMigrationStep[];
  onlineHooks?: OnlineMigrationHooks;
  onAfterStageA?: () => Promise<void> | void;
}

export interface MigrationExecutionResult {
  lockTimeoutMs: number;
  onlineOutcomes: OnlineMigrationStepOutcome[];
}

function resolveDefaultLockTimeoutMs(): number {
  const raw = process.env.MIGRATION_LOCK_TIMEOUT_MS;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 300_000) {
      return parsed;
    }
  }
  return 10_000;
}

/**
 * 使用非阻塞 `pg_try_advisory_lock` + Node 侧轮询等待获取全局迁移咨询锁：
 * 原因：若等待方直接阻塞在 PostgreSQL `SELECT pg_advisory_lock(...)` 语句上，等待方连接会持续持有活跃
 * VirtualXactId；而持锁方在阶段 B 执行 `CREATE INDEX CONCURRENTLY` 时必须等待库内所有在途 VirtualXactId 结束，
 * 二者将形成数据库死锁（SQLSTATE 40P01）。采用 try-lock 在连接层瞬间返回，等待期间不持有任何 PG 事务或虚拟 XID。
 */
async function acquireAdvisoryLockWithoutHoldingVxid(
  pool: Pool,
  lockId: number,
  waitTimeoutMs: number = 120_000
): Promise<import("pg").PoolClient> {
  const client = await pool.connect();
  const startedAt = Date.now();
  let attempt = 0;

  while (true) {
    const res = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_lock($1) AS acquired",
      [lockId]
    );
    if (res.rows[0]?.acquired) {
      return client;
    }

    if (Date.now() - startedAt >= waitTimeoutMs) {
      client.release();
      throw new Error(
        `Timed out waiting ${waitTimeoutMs}ms for PostgreSQL migration advisory lock (${lockId})`
      );
    }

    attempt += 1;
    const delayMs = Math.min(200, 25 + attempt * 15);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

/**
 * 两阶段 PostgreSQL 迁移执行器（向后兼容 V1 `runMigrationsWithLock(pool, folder)` 调用签名）：
 * - 全程在单把 PostgreSQL Advisory Lock（88420191）串行保护下运行（try-lock 防 CONCURRENTLY 死锁）；
 * - 阶段 A（Drizzle 事务段）：设置 `lock_timeout` 后执行 `drizzle/*.sql`，失败则事务完整回滚；
 * - 阶段 B（非事务在线维护段）：在阶段 A 提交后的 autocommit 连接上执行 `CREATE INDEX CONCURRENTLY` 与
 *   `VALIDATE CONSTRAINT`，并支持中断后清理 `INVALID` 索引自愈。
 */
export async function runMigrationsWithLock(
  pool: Pool,
  migrationsFolderOrOptions: string | MigrationRunnerOptions = path.resolve(process.cwd(), "drizzle")
): Promise<MigrationExecutionResult> {
  const options: MigrationRunnerOptions =
    typeof migrationsFolderOrOptions === "string"
      ? { migrationsFolder: migrationsFolderOrOptions }
      : migrationsFolderOrOptions;

  const migrationsFolder =
    options.migrationsFolder ?? path.resolve(process.cwd(), "drizzle");
  const lockTimeoutMs = options.lockTimeoutMs ?? resolveDefaultLockTimeoutMs();
  if (!Number.isInteger(lockTimeoutMs) || lockTimeoutMs <= 0 || lockTimeoutMs > 300_000) {
    throw new Error(`Invalid lockTimeoutMs: ${lockTimeoutMs}`);
  }
  const onlineMigrations = options.onlineMigrations ?? DEFAULT_ONLINE_MIGRATIONS;

  logger.info("Acquiring PostgreSQL migration advisory lock", {
    lockId: MIGRATION_ADVISORY_LOCK_ID,
    lockTimeoutMs,
  });
  const client = await acquireAdvisoryLockWithoutHoldingVxid(
    pool,
    MIGRATION_ADVISORY_LOCK_ID,
    options.advisoryLockWaitTimeoutMs ?? 120_000
  );
  try {
    // 阶段 A：在 lock_timeout 保护下执行 Drizzle 事务迁移
    await client.query(`SET lock_timeout = '${lockTimeoutMs}ms'`);
    try {
      const db = drizzle(client);
      await migrate(db, { migrationsFolder });
    } finally {
      await client.query("RESET lock_timeout").catch(() => undefined);
    }

    if (options.onAfterStageA) {
      await options.onAfterStageA();
    }

    // 阶段 B：在同一持咨询锁的非事务 autocommit 连接上执行 CONCURRENTLY 与 VALIDATE
    const onlineOutcomes = await runOnlineMigrations(
      client,
      onlineMigrations,
      options.onlineHooks
    );

    logger.info("Database migrations (Stage A + Stage B) completed successfully", {
      migrationsFolder,
      onlineSteps: onlineOutcomes.length,
    });

    return {
      lockTimeoutMs,
      onlineOutcomes,
    };
  } finally {
    try {
      await client.query("RESET lock_timeout").catch(() => undefined);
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
