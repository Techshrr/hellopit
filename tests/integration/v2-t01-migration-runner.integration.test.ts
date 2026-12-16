import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MIGRATION_ADVISORY_LOCK_ID,
  runMigrationsWithLock,
} from "@/shared/db/migrate";
import {
  DEFAULT_ONLINE_MIGRATIONS,
  type OnlineMigrationStep,
} from "@/shared/db/online-migrations";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL } = assertIsolatedTestEnv();
const REPO_ROOT = process.cwd();
const FULL_DRIZZLE_DIR = path.join(REPO_ROOT, "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function makeTempDbName(prefix: string): string {
  return `hp_t01_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
}

describe("V2-T01 two-phase PostgreSQL migration runner & 11-module ESLint guard", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];

  async function createScratchDb(prefix: string): Promise<{ dbName: string; url: string; pool: Pool }> {
    const dbName = makeTempDbName(prefix);
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    return { dbName, url, pool };
  }

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
    await adminPool.query("SELECT 1");
  });

  afterAll(async () => {
    for (const dbName of createdDbs) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName]
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminPool.end();
  });

  it("applies full Stage A + Stage B migrations on an empty DB and is idempotent on rerun", async () => {
    const { pool } = await createScratchDb("empty");
    try {
      const first = await runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
      });
      expect(first.onlineOutcomes.map((o) => o.action)).toEqual(
        DEFAULT_ONLINE_MIGRATIONS.map(() => "applied")
      );

      const idxRes = await pool.query<{ indisvalid: boolean }>(
        `SELECT i.indisvalid
         FROM pg_class c
         JOIN pg_index i ON i.indexrelid = c.oid
         WHERE c.relname = 'topics_merchant_created_idx'`
      );
      expect(idxRes.rows[0]?.indisvalid).toBe(true);

      const pinnedIdxRes = await pool.query<{ indisvalid: boolean }>(
        `SELECT i.indisvalid
         FROM pg_class c
         JOIN pg_index i ON i.indexrelid = c.oid
         WHERE c.relname = 'topics_active_pinned_idx'`
      );
      expect(pinnedIdxRes.rows[0]?.indisvalid).toBe(true);

      const chkRes = await pool.query<{ convalidated: boolean }>(
        `SELECT convalidated FROM pg_constraint WHERE conname = 'topics_author_party_consistency_chk'`
      );
      expect(chkRes.rows[0]?.convalidated).toBe(true);

      const pinChkRes = await pool.query<{ convalidated: boolean }>(
        `SELECT convalidated FROM pg_constraint WHERE conname = 'topics_pin_scope_chk'`
      );
      expect(pinChkRes.rows[0]?.convalidated).toBe(true);

      const second = await runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
      });
      expect(second.onlineOutcomes.map((o) => o.action)).toEqual(
        DEFAULT_ONLINE_MIGRATIONS.map(() => "skipped_already_applied")
      );
    } finally {
      await pool.end();
    }
  });

  it("upgrades V1 0000-0019 historical data compatibly and enforces NOT VALID -> VALIDATE & widened target_type", async () => {
    const { pool } = await createScratchDb("v1_upgrade");
    const tempV1Migrations = await fs.mkdtemp(path.join(os.tmpdir(), "hp-v1-mig-"));
    try {
      // 复制 0000..0019 与精简版 _journal.json，真实构造 V1 历史数据库
      await fs.mkdir(path.join(tempV1Migrations, "meta"), { recursive: true });
      const files = await fs.readdir(FULL_DRIZZLE_DIR);
      for (const file of files) {
        if (/^00(0\d|1\d)_.*\.sql$/.test(file)) {
          await fs.copyFile(
            path.join(FULL_DRIZZLE_DIR, file),
            path.join(tempV1Migrations, file)
          );
        }
      }
      const journalRaw = JSON.parse(
        await fs.readFile(path.join(FULL_DRIZZLE_DIR, "meta", "_journal.json"), "utf8")
      ) as { version: string; dialect: string; entries: Array<{ idx: number }> };
      journalRaw.entries = journalRaw.entries.filter((e) => e.idx <= 19);
      await fs.writeFile(
        path.join(tempV1Migrations, "meta", "_journal.json"),
        JSON.stringify(journalRaw, null, 2)
      );

      await runMigrationsWithLock(pool, {
        migrationsFolder: tempV1Migrations,
        onlineMigrations: [],
      });

      // 插入 V1 既有存量数据
      await pool.query(
        `INSERT INTO accounts (public_id, username, username_lower, email, email_lower)
         VALUES ('accv10000001', 'v1user', 'v1user', 'v1@example.com', 'v1@example.com')`
      );
      await pool.query(
        `INSERT INTO topics (public_id, node_id, author_account_id, title, body_markdown, body_html)
         VALUES ('topv10000001', 1, 1, 'V1 Topic', 'body', '<p>body</p>')`
      );
      await pool.query(
        `INSERT INTO reports (public_id, reporter_account_id, target_type, target_public_id, reason)
         VALUES ('repv10000001', 1, 'topic', 'topv10000001', 'spam')`
      );

      // 升级至 V2 0020+ + 阶段 B
      const upgraded = await runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
      });
      expect(upgraded.onlineOutcomes.map((o) => o.action)).toEqual(
        DEFAULT_ONLINE_MIGRATIONS.map(() => "applied")
      );

      const acct = await pool.query<{
        locale: string;
        time_zone: string;
        residence_country_code: string | null;
      }>(`SELECT locale, time_zone, residence_country_code FROM accounts WHERE public_id = 'accv10000001'`);
      expect(acct.rows[0]).toEqual({
        locale: "zh-CN",
        time_zone: "UTC",
        residence_country_code: null,
      });

      const topic = await pool.query<{ author_party_type: string; merchant_id: number | null }>(
        `SELECT author_party_type, merchant_id FROM topics WHERE public_id = 'topv10000001'`
      );
      expect(topic.rows[0]).toEqual({ author_party_type: "member", merchant_id: null });

      // 验证扩宽后的 reports.target_type 可以容纳 17 字符 'trade_transaction'
      await pool.query(
        `INSERT INTO reports (public_id, reporter_account_id, target_type, target_public_id, category, reporter_visible_status, reason)
         VALUES ('repv20000001', 1, 'trade_transaction', 'txv200000001', 'fraud', 'submitted', 'test transaction report')`
      );

      // 验证阶段 B 校验后的 CHECK 约束阻止不一致行写入
      await expect(
        pool.query(
          `INSERT INTO topics (public_id, node_id, author_account_id, author_party_type, merchant_id, title, body_markdown, body_html)
           VALUES ('topbad000001', 1, 1, 'merchant', NULL, 'bad', 'body', '<p>body</p>')`
        )
      ).rejects.toThrow();
    } finally {
      await fs.rm(tempV1Migrations, { recursive: true, force: true });
      await pool.end();
    }
  });

  it("holds the PostgreSQL advisory lock across BOTH Stage A and Stage B against concurrent runners", async () => {
    const { pool } = await createScratchDb("concurrent_lock");
    try {
      const timeline: string[] = [];
      let releaseFirstStageB!: () => void;
      const firstEnteredStageB = new Promise<void>((resolve) => {
        const waitGate = new Promise<void>((res) => {
          releaseFirstStageB = res;
        });

        void runMigrationsWithLock(pool, {
          migrationsFolder: FULL_DRIZZLE_DIR,
          onAfterStageA: async () => {
            timeline.push("runner1:afterStageA_beforeStageB");
            resolve();
            await waitGate;
          },
          onlineHooks: {
            onBeforeStep: (step) => {
              timeline.push(`runner1:stageB:${step.id}`);
            },
          },
        });
      });

      await firstEnteredStageB;

      // 在 runner1 停留在 Stage A 之后、Stage B 之前期间，验证同库咨询锁仍被占住
      const lockProbe = await pool.connect();
      try {
        const tryRes = await lockProbe.query<{ acquired: boolean }>(
          `SELECT pg_try_advisory_lock($1) AS acquired`,
          [MIGRATION_ADVISORY_LOCK_ID]
        );
        expect(tryRes.rows[0]?.acquired).toBe(false);
      } finally {
        lockProbe.release();
      }

      // 启动第二个并发迁移器，应阻塞等待直至 runner1 完成 Stage B
      const runner2Promise = runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
        onlineHooks: {
          onBeforeStep: (step) => {
            timeline.push(`runner2:stageB:${step.id}`);
          },
        },
      }).then((res) => {
        timeline.push("runner2:finished");
        return res;
      });

      await new Promise((r) => setTimeout(r, 150));
      expect(timeline).not.toContain("runner2:finished");

      releaseFirstStageB();
      const runner2Result = await runner2Promise;
      expect(runner2Result.onlineOutcomes.map((o) => o.action)).toEqual(
        DEFAULT_ONLINE_MIGRATIONS.map(() => "skipped_already_applied")
      );
      const lastStepId = DEFAULT_ONLINE_MIGRATIONS.at(-1)!.id;
      const r1LastStageBIdx = timeline.indexOf(`runner1:stageB:${lastStepId}`);
      const r2FinishIdx = timeline.indexOf("runner2:finished");
      expect(r1LastStageBIdx).toBeGreaterThan(-1);
      expect(r2FinishIdx).toBeGreaterThan(r1LastStageBIdx);
    } finally {
      await pool.end();
    }
  });

  it("self-heals an interrupted INVALID concurrent index and resumes failed Stage B cleanly", async () => {
    const { pool } = await createScratchDb("invalid_recover");
    try {
      await runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
        onlineMigrations: [],
      });

      // 构造真实 PostgreSQL 原生 INVALID 并发索引（非伪造）
      await pool.query(`CREATE TABLE public.concurrent_probe (id serial PRIMARY KEY, code text NOT NULL)`);
      await pool.query(`INSERT INTO public.concurrent_probe (code) VALUES ('dup'), ('dup')`);

      await expect(
        pool.query(
          `CREATE UNIQUE INDEX CONCURRENTLY probe_code_uq_idx ON public.concurrent_probe (code)`
        )
      ).rejects.toThrow();

      const brokenState = await pool.query<{ indisvalid: boolean }>(
        `SELECT i.indisvalid FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid WHERE c.relname = 'probe_code_uq_idx'`
      );
      expect(brokenState.rows[0]?.indisvalid).toBe(false);

      // 修复数据冲突后测试 Stage B 自动识别 INVALID 索引并 DROP CONCURRENTLY + 重建，且模拟第二步失败后重试恢复
      await pool.query(`DELETE FROM public.concurrent_probe WHERE id = 2`);

      const steps: OnlineMigrationStep[] = [
        {
          id: "probe_step_1_unique_idx",
          kind: "concurrent_index",
          description: "rebuild unique index after invalid state",
          schema: "public",
          indexName: "probe_code_uq_idx",
          sql: `CREATE UNIQUE INDEX CONCURRENTLY "probe_code_uq_idx" ON "public"."concurrent_probe" ("code")`,
        },
        {
          id: "probe_step_2_idx",
          kind: "concurrent_index",
          description: "second concurrent index",
          schema: "public",
          indexName: "probe_id_idx",
          sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "probe_id_idx" ON "public"."concurrent_probe" ("id")`,
        },
      ];

      await expect(
        runMigrationsWithLock(pool, {
          migrationsFolder: FULL_DRIZZLE_DIR,
          onlineMigrations: steps,
          onlineHooks: {
            onBeforeStep: (step) => {
              if (step.id === "probe_step_2_idx") {
                throw new Error("Simulated Stage B failure on step 2");
              }
            },
          },
        })
      ).rejects.toThrow("Simulated Stage B failure on step 2");

      // 第一步已修复为有效索引并登记；重试时仅执行第二步
      const healed = await pool.query<{ indisvalid: boolean }>(
        `SELECT i.indisvalid FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid WHERE c.relname = 'probe_code_uq_idx'`
      );
      expect(healed.rows[0]?.indisvalid).toBe(true);

      const resumed = await runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
        onlineMigrations: steps,
      });
      expect(resumed.onlineOutcomes).toEqual([
        { id: "probe_step_1_unique_idx", action: "skipped_already_applied" },
        { id: "probe_step_2_idx", action: "applied" },
      ]);
    } finally {
      await pool.end();
    }
  });

  it("aborts cleanly on lock_timeout and causes migrate-cli to exit non-zero so app startup is blocked", async () => {
    const { url, pool } = await createScratchDb("lock_timeout");
    const tempV1Migrations = await fs.mkdtemp(path.join(os.tmpdir(), "hp-lock-mig-"));
    try {
      // 先准备 V1 0000-0019 基线，让下一次运行停在 0020 修改 topics 时遇到锁冲突
      await fs.mkdir(path.join(tempV1Migrations, "meta"), { recursive: true });
      const files = await fs.readdir(FULL_DRIZZLE_DIR);
      for (const file of files) {
        if (/^00(0\d|1\d)_.*\.sql$/.test(file)) {
          await fs.copyFile(
            path.join(FULL_DRIZZLE_DIR, file),
            path.join(tempV1Migrations, file)
          );
        }
      }
      const journalRaw = JSON.parse(
        await fs.readFile(path.join(FULL_DRIZZLE_DIR, "meta", "_journal.json"), "utf8")
      ) as { version: string; dialect: string; entries: Array<{ idx: number }> };
      journalRaw.entries = journalRaw.entries.filter((e) => e.idx <= 19);
      await fs.writeFile(
        path.join(tempV1Migrations, "meta", "_journal.json"),
        JSON.stringify(journalRaw, null, 2)
      );

      await runMigrationsWithLock(pool, {
        migrationsFolder: tempV1Migrations,
        onlineMigrations: [],
      });

      const blockerClient = await pool.connect();
      try {
        await blockerClient.query("BEGIN");
        await blockerClient.query("LOCK TABLE public.topics IN ACCESS EXCLUSIVE MODE");

        // 模拟 Docker `node dist/migrate.cjs && echo APP_STARTED`：CLI 必须以非 0 退出且禁止打印 APP_STARTED
        const cliRes = spawnSync(
          "pnpm exec tsx src/shared/db/migrate-cli.ts && echo APP_SHOULD_NOT_START",
          {
            cwd: REPO_ROOT,
            shell: true,
            env: {
              ...process.env,
              DATABASE_URL: url,
              MIGRATION_LOCK_TIMEOUT_MS: "300",
            },
            encoding: "utf8",
            timeout: 20_000,
          }
        );

        expect(cliRes.status).not.toBe(0);
        expect(`${cliRes.stdout}\n${cliRes.stderr}`).not.toContain("APP_SHOULD_NOT_START");
      } finally {
        await blockerClient.query("ROLLBACK").catch(() => undefined);
        blockerClient.release();
      }

      // 确认事务已完整回滚（accounts 尚未被加入 locale，且未误登记 0020）
      const colCheck = await pool.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'accounts' AND column_name = 'locale'`
      );
      expect(colCheck.rows.length).toBe(0);

      // 释放锁后再次执行，能正常完成升级
      const recoverRes = await runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
      });
      expect(recoverRes.onlineOutcomes.map((o) => o.action)).toEqual(
        DEFAULT_ONLINE_MIGRATIONS.map(() => "applied")
      );
    } finally {
      await fs.rm(tempV1Migrations, { recursive: true, force: true });
      await pool.end();
    }
  });

  it("blocks forbidden cross-module DAG reverse imports via 11-module ESLint config", async () => {
    const { ESLint } = await import("eslint");
    const eslint = new ESLint({ cwd: REPO_ROOT });

    const badIdentityFile = path.join(REPO_ROOT, "src/modules/identity/__t01_lint_probe__.ts");
    const results = await eslint.lintText(
      `import { getNotificationDeps } from "@/modules/notification";\nimport { MERCHANT_MODULE_NAME } from "@/modules/merchant/schema";\nexport { getNotificationDeps, MERCHANT_MODULE_NAME };\n`,
      { filePath: badIdentityFile }
    );

    const messages = results[0]?.messages ?? [];
    const ruleErrors = messages.filter((m) => m.ruleId === "no-restricted-imports");
    expect(ruleErrors.length).toBeGreaterThanOrEqual(2);
    expect(ruleErrors.some((m) => m.message.includes("DAG 分层"))).toBe(true);
    expect(ruleErrors.some((m) => m.message.includes("禁止绕过公开入口"))).toBe(true);
  });
});
