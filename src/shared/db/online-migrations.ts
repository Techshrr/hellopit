import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { createLogger } from "../logger";

const logger = createLogger("db-online-migrations");

export type OnlineMigrationStep =
  | {
      id: string;
      kind: "concurrent_index";
      description: string;
      schema: string;
      indexName: string;
      sql: string;
    }
  | {
      id: string;
      kind: "validate_constraint";
      description: string;
      schema: string;
      tableName: string;
      constraintName: string;
      sql: string;
    };

export interface OnlineMigrationStepOutcome {
  id: string;
  action: "applied" | "repaired_invalid" | "skipped_already_applied" | "adopted_existing";
}

export interface OnlineMigrationHooks {
  onBeforeStep?: (step: OnlineMigrationStep) => Promise<void> | void;
}

const IDENTIFIER_SAFE_REGEX = /^[a-z_][a-z0-9_]*$/;

function quoteIdent(ident: string): string {
  if (!IDENTIFIER_SAFE_REGEX.test(ident)) {
    throw new Error(`Unsafe PostgreSQL identifier in online migration: ${ident}`);
  }
  return `"${ident}"`;
}

export function computeOnlineStepChecksum(step: OnlineMigrationStep): string {
  return crypto
    .createHash("sha256")
    .update(`${step.id}\n${step.kind}\n${step.sql}`)
    .digest("hex");
}

/**
 * V2 阶段 B 非事务在线维护步骤注册表（仅承载不可包入 Drizzle 事务的 CONCURRENTLY 与两段式 VALIDATE）。
 */
export const DEFAULT_ONLINE_MIGRATIONS: readonly OnlineMigrationStep[] = [
  {
    id: "20261214_01_topics_merchant_created_idx",
    kind: "concurrent_index",
    description: "并发创建 topics 商家归属部分索引（不阻塞读写）",
    schema: "public",
    indexName: "topics_merchant_created_idx",
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "topics_merchant_created_idx" ON "public"."topics" ("merchant_id", "created_at") WHERE "merchant_id" IS NOT NULL`,
  },
  {
    id: "20261214_02_validate_topics_author_party_chk",
    kind: "validate_constraint",
    description: "阶段 B 非阻塞校验 topics 发帖主体一致性 CHECK 约束",
    schema: "public",
    tableName: "topics",
    constraintName: "topics_author_party_consistency_chk",
    sql: `ALTER TABLE "public"."topics" VALIDATE CONSTRAINT "topics_author_party_consistency_chk"`,
  },
  {
    id: "20261216_01_topics_active_pinned_idx",
    kind: "concurrent_index",
    description: "并发创建有效置顶帖子排序部分索引（不阻塞读写）",
    schema: "public",
    indexName: "topics_active_pinned_idx",
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "topics_active_pinned_idx" ON "public"."topics" ("pin_scope", "pin_priority" DESC, "updated_at" DESC) WHERE "is_pinned" = true AND "status" = 'active'`,
  },
  {
    id: "20261216_02_validate_topics_pin_scope_chk",
    kind: "validate_constraint",
    description: "阶段 B 非阻塞校验 topics 置顶范围 CHECK 约束",
    schema: "public",
    tableName: "topics",
    constraintName: "topics_pin_scope_chk",
    sql: `ALTER TABLE "public"."topics" VALIDATE CONSTRAINT "topics_pin_scope_chk"`,
  },
];

async function ensureOnlineTrackingTable(client: PoolClient): Promise<void> {
  await client.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."drizzle_online_migrations" (
      "id" text PRIMARY KEY,
      "checksum" text NOT NULL,
      "applied_at" timestamptz NOT NULL DEFAULT now()
    )
  `);
}

async function inspectIndexState(
  client: PoolClient,
  schema: string,
  indexName: string
): Promise<{ exists: boolean; valid: boolean }> {
  const res = await client.query<{ indisvalid: boolean }>(
    `
      SELECT i.indisvalid
      FROM pg_catalog.pg_class c
      INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      INNER JOIN pg_catalog.pg_index i ON i.indexrelid = c.oid
      WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind IN ('i', 'I')
      LIMIT 1
    `,
    [schema, indexName]
  );
  if (res.rows.length === 0) {
    return { exists: false, valid: false };
  }
  return { exists: true, valid: Boolean(res.rows[0]!.indisvalid) };
}

async function inspectConstraintState(
  client: PoolClient,
  schema: string,
  tableName: string,
  constraintName: string
): Promise<{ exists: boolean; validated: boolean }> {
  const res = await client.query<{ convalidated: boolean }>(
    `
      SELECT con.convalidated
      FROM pg_catalog.pg_constraint con
      INNER JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
      INNER JOIN pg_catalog.pg_namespace n ON n.oid = rel.relnamespace
      WHERE n.nspname = $1 AND rel.relname = $2 AND con.conname = $3
      LIMIT 1
    `,
    [schema, tableName, constraintName]
  );
  if (res.rows.length === 0) {
    return { exists: false, validated: false };
  }
  return { exists: true, validated: Boolean(res.rows[0]!.convalidated) };
}

/**
 * 在持全局迁移咨询锁且处于非事务 autocommit 状态的连接上，幂等执行阶段 B 在线迁移步骤。
 * - 若发现上次中断留下的 INVALID 索引，自动执行 DROP INDEX CONCURRENTLY 清理并重建；
 * - 全程不允许包裹在 BEGIN/COMMIT 事务块内。
 */
export async function runOnlineMigrations(
  client: PoolClient,
  steps: readonly OnlineMigrationStep[] = DEFAULT_ONLINE_MIGRATIONS,
  hooks: OnlineMigrationHooks = {}
): Promise<OnlineMigrationStepOutcome[]> {
  await ensureOnlineTrackingTable(client);
  const outcomes: OnlineMigrationStepOutcome[] = [];

  for (const step of steps) {
    const checksum = computeOnlineStepChecksum(step);
    const recorded = await client.query<{ checksum: string }>(
      `SELECT checksum FROM "drizzle"."drizzle_online_migrations" WHERE id = $1 LIMIT 1`,
      [step.id]
    );

    if (recorded.rows.length > 0) {
      if (step.kind === "concurrent_index") {
        const idx = await inspectIndexState(client, step.schema, step.indexName);
        if (idx.exists && idx.valid) {
          outcomes.push({ id: step.id, action: "skipped_already_applied" });
          continue;
        }
        // 即便曾有登记，若线上实查索引丢失或无效，仍清理登记并自愈重建
        await client.query(
          `DELETE FROM "drizzle"."drizzle_online_migrations" WHERE id = $1`,
          [step.id]
        );
      } else {
        const con = await inspectConstraintState(
          client,
          step.schema,
          step.tableName,
          step.constraintName
        );
        if (con.exists && con.validated) {
          outcomes.push({ id: step.id, action: "skipped_already_applied" });
          continue;
        }
        await client.query(
          `DELETE FROM "drizzle"."drizzle_online_migrations" WHERE id = $1`,
          [step.id]
        );
      }
    }

    if (hooks.onBeforeStep) {
      await hooks.onBeforeStep(step);
    }

    if (step.kind === "concurrent_index") {
      const idx = await inspectIndexState(client, step.schema, step.indexName);
      let repairedInvalid = false;

      if (idx.exists && idx.valid) {
        await client.query(
          `INSERT INTO "drizzle"."drizzle_online_migrations" (id, checksum) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
          [step.id, checksum]
        );
        outcomes.push({ id: step.id, action: "adopted_existing" });
        continue;
      }

      if (idx.exists && !idx.valid) {
        repairedInvalid = true;
        logger.warn("Detected INVALID concurrent index from interrupted migration; dropping before rebuild", {
          stepId: step.id,
          schema: step.schema,
          indexName: step.indexName,
        });
        await client.query(
          `DROP INDEX CONCURRENTLY IF EXISTS ${quoteIdent(step.schema)}.${quoteIdent(step.indexName)}`
        );
      }

      await client.query(step.sql);

      const postCheck = await inspectIndexState(client, step.schema, step.indexName);
      if (!postCheck.exists || !postCheck.valid) {
        throw new Error(
          `Online concurrent index "${step.schema}.${step.indexName}" is missing or INVALID after execution`
        );
      }

      await client.query(
        `INSERT INTO "drizzle"."drizzle_online_migrations" (id, checksum) VALUES ($1, $2)`,
        [step.id, checksum]
      );
      outcomes.push({
        id: step.id,
        action: repairedInvalid ? "repaired_invalid" : "applied",
      });
      continue;
    }

    // kind === "validate_constraint"
    const preCon = await inspectConstraintState(
      client,
      step.schema,
      step.tableName,
      step.constraintName
    );
    if (!preCon.exists) {
      throw new Error(
        `Target constraint "${step.schema}.${step.tableName}.${step.constraintName}" does not exist for Stage B validation`
      );
    }
    if (preCon.validated) {
      await client.query(
        `INSERT INTO "drizzle"."drizzle_online_migrations" (id, checksum) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
        [step.id, checksum]
      );
      outcomes.push({ id: step.id, action: "adopted_existing" });
      continue;
    }

    await client.query(step.sql);

    const postCon = await inspectConstraintState(
      client,
      step.schema,
      step.tableName,
      step.constraintName
    );
    if (!postCon.validated) {
      throw new Error(
        `Constraint "${step.constraintName}" is still NOT VALID after Stage B validation`
      );
    }

    await client.query(
      `INSERT INTO "drizzle"."drizzle_online_migrations" (id, checksum) VALUES ($1, $2)`,
      [step.id, checksum]
    );
    outcomes.push({ id: step.id, action: "applied" });
  }

  return outcomes;
}
