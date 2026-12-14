import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bootstrapEmailDomainAllowlist,
  isEmailAllowlistConfigured,
} from "@/modules/identity";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
const REPO_ROOT = process.cwd();
const FULL_DRIZZLE_DIR = path.join(REPO_ROOT, "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

describe("V2-T20 V1->V2 两阶段升级迁移、应用回滚前向兼容与 allowlist 引导演练", () => {
  let adminPool: Pool;
  const redis = createRedisClient(redisUrl);
  const createdDbs: string[] = [];

  async function createScratchDb(prefix: string): Promise<{ dbName: string; pool: Pool }> {
    const dbName = `hp_t20_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const pool = new Pool({ connectionString: buildDbUrl(BASE_TEST_DB_URL, dbName) });
    return { dbName, pool };
  }

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
    await adminPool.query("SELECT 1");
  });

  afterAll(async () => {
    await redis.quit().catch(() => redis.disconnect());
    for (const dbName of createdDbs) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName]
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminPool.end();
  });

  it("在真实 V1 存量库上执行两阶段升级迁移：零数据丢失、Stage B 索引全有效、纯 V1 写兼容回滚、allowlist 默认拒绝到受控引导", async () => {
    const { pool } = await createScratchDb("upgrade_drill");
    const tempV1Migrations = await fs.mkdtemp(path.join(os.tmpdir(), "hp-t20-v1-"));
    try {
      // 1. 构造纯 V1（0000-0019）历史数据库
      await fs.mkdir(path.join(tempV1Migrations, "meta"), { recursive: true });
      const files = await fs.readdir(FULL_DRIZZLE_DIR);
      for (const file of files) {
        if (/^00(0\d|1\d)_.*\.sql$/.test(file)) {
          await fs.copyFile(path.join(FULL_DRIZZLE_DIR, file), path.join(tempV1Migrations, file));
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

      // 2. 写入完整 V1 历史存量行：accounts, tabs, nodes, topics, trade_details, replies, moderation_logs
      const accRes = await pool.query<{ id: number }>(
        `INSERT INTO accounts (public_id, username, username_lower, email, email_lower, trust_level, role)
         VALUES ('accv1hist001', 'v1_veteran', 'v1_veteran', 'v1hist@example.com', 'v1hist@example.com', 4, 'member')
         RETURNING id`
      );
      const v1AccountId = accRes.rows[0]!.id;

      const tabRes = await pool.query<{ id: number }>(
        `INSERT INTO tabs (slug, name, sort_order)
         VALUES ('v1-trade-tab', 'V1 交易频道', 1)
         RETURNING id`
      );
      const v1TabId = tabRes.rows[0]!.id;

      const nodeRes = await pool.query<{ id: number }>(
        `INSERT INTO nodes (tab_id, slug, name, is_trade_enabled, sort_order)
         VALUES ($1, 'v1-trade-node', 'V1 交易区', true, 1)
         RETURNING id`,
        [v1TabId]
      );
      const v1NodeId = nodeRes.rows[0]!.id;

      const topicRes = await pool.query<{ id: number }>(
        `INSERT INTO topics (public_id, node_id, author_account_id, title, body_markdown, body_html, topic_type)
         VALUES ('topv1hist001', $1, $2, 'V1 历史闲置服务器转让', '配置 2C4G', '<p>配置 2C4G</p>', 'trade')
         RETURNING id`,
        [v1NodeId, v1AccountId]
      );
      const v1TopicId = topicRes.rows[0]!.id;

      await pool.query(
        `INSERT INTO trade_details (topic_id, trade_kind, trade_status, price_amount, currency, is_negotiable)
         VALUES ($1, 'sell', 'Active', '88.00', 'CNY', true)`,
        [v1TopicId]
      );

      await pool.query(
        `INSERT INTO replies (public_id, topic_id, floor, author_account_id, body_markdown, body_html)
         VALUES ('repv1hist001', $1, 1, $2, '已 PM 咨询', '<p>已 PM 咨询</p>')`,
        [v1TopicId, v1AccountId]
      );

      await pool.query(
        `INSERT INTO moderation_logs (public_id, actor_account_id, actor_role, action, target_type, target_public_id, node_id, reason)
         VALUES ('mlgv1hist001', $1, 'admin', 'node_create', 'node', 'v1-trade-node', $2, 'V1 seed audit')`,
        [v1AccountId, v1NodeId]
      );

      // 3. 在真实 V1 存量库上执行完整的 V2 两阶段迁移（Stage A + Stage B）
      const upgradeResult = await runMigrationsWithLock(pool, {
        migrationsFolder: FULL_DRIZZLE_DIR,
      });
      expect(upgradeResult.onlineOutcomes.length).toBeGreaterThanOrEqual(2);
      expect(upgradeResult.onlineOutcomes.every((o) => o.action === "applied")).toBe(true);

      // 4. 校验历史数据零丢失与新增列默认值合法
      const accCheck = await pool.query<{
        username: string;
        trust_level: number;
        locale: string;
        time_zone: string;
      }>(
        `SELECT username, trust_level, locale, time_zone FROM accounts WHERE public_id = 'accv1hist001'`
      );
      expect(accCheck.rows[0]).toEqual({
        username: "v1_veteran",
        trust_level: 4,
        locale: "zh-CN",
        time_zone: "UTC",
      });

      const countsCheck = await pool.query<{
        topic_cnt: string;
        trade_cnt: string;
        reply_cnt: string;
        log_cnt: string;
      }>(`SELECT
        (SELECT count(*) FROM topics WHERE public_id = 'topv1hist001') AS topic_cnt,
        (SELECT count(*) FROM trade_details WHERE topic_id = ${v1TopicId}) AS trade_cnt,
        (SELECT count(*) FROM replies WHERE public_id = 'repv1hist001') AS reply_cnt,
        (SELECT count(*) FROM moderation_logs WHERE public_id = 'mlgv1hist001') AS log_cnt`);
      expect(countsCheck.rows[0]).toEqual({
        topic_cnt: "1",
        trade_cnt: "1",
        reply_cnt: "1",
        log_cnt: "1",
      });

      // 5. 校验全库无残留 indisvalid = false 的无效索引
      const invalidIdxRes = await pool.query<{ relname: string }>(
        `SELECT c.relname
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indexrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND i.indisvalid = false`
      );
      expect(invalidIdxRes.rows).toHaveLength(0);

      // 6. 应用版本回滚兼容演练：使用纯 V1 列清单在 V2 Schema 上写入，确保无 NOT NULL 破坏
      await pool.query(
        `INSERT INTO accounts (public_id, username, username_lower, email, email_lower)
         VALUES ('accv1rbk0002', 'v1_rollback', 'v1_rollback', 'rbk@example.com', 'rbk@example.com')`
      );
      await pool.query(
        `INSERT INTO topics (public_id, node_id, author_account_id, title, body_markdown, body_html)
         VALUES ('topv1rbk0002', $1, $2, 'Rollback Compatible Topic', 'body', '<p>body</p>')`,
        [v1NodeId, v1AccountId]
      );
      await pool.query(
        `INSERT INTO replies (public_id, topic_id, floor, author_account_id, body_markdown, body_html)
         VALUES ('repv1rbk0002', $1, 2, $2, 'Rollback Reply', '<p>Rollback Reply</p>')`,
        [v1TopicId, v1AccountId]
      );
      await pool.query(
        `INSERT INTO reports (public_id, reporter_account_id, target_type, target_public_id, reason)
         VALUES ('repv1rbk0002', $1, 'topic', 'topv1rbk0002', 'rollback compat')`,
        [v1AccountId]
      );

      // 7. 校验 EMPTY_ALLOWLIST -> DENY 与 bootstrapEmailDomainAllowlist 幂等及审计
      const db = createDatabase(pool);
      expect(await isEmailAllowlistConfigured(db)).toBe(false);

      const firstBootstrap = await bootstrapEmailDomainAllowlist(
        { db, redis },
        {
          domains: ["example.com", "corp.example.com"],
          actorLabel: "t20-drill-ops",
          reason: "V2-T20 Drill Ticket #63",
          source: "bootstrap_cli",
        }
      );
      expect(firstBootstrap.addedOrUpdated).toEqual(["example.com", "corp.example.com"]);
      expect(await isEmailAllowlistConfigured(db)).toBe(true);

      // 二次重复引导保持幂等且留存独立审计记录
      await bootstrapEmailDomainAllowlist(
        { db, redis },
        {
          domains: ["example.com"],
          actorLabel: "t20-drill-ops",
          reason: "V2-T20 Drill Idempotent Rerun",
          source: "bootstrap_cli",
        }
      );
      const auditsRes = await pool.query<{ cnt: string }>(
        `SELECT count(*) AS cnt FROM email_domain_allowlist_audits WHERE source = 'bootstrap_cli'`
      );
      expect(Number(auditsRes.rows[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(2);
    } finally {
      await fs.rm(tempV1Migrations, { recursive: true, force: true });
      await pool.end();
    }
  });
});
