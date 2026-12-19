import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deleteAccount,
  getPublicAccountAvatarBinary,
  markSessionReauthenticated,
  uploadAccountAvatar,
} from "@/modules/identity";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const execFileAsync = promisify(execFile);
const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

describe("0037_account_avatar 旧版升级兼容性、注销清理与备份恢复集成测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const redis = createRedisClient(redisUrl);
  const createdDbs: string[] = [];

  async function createScratchDb(prefix: string): Promise<{ dbName: string; pool: Pool }> {
    const dbName = `hp_av_upg_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const pool = new Pool({ connectionString: buildDbUrl(BASE_TEST_DB_URL, dbName) });
    return { dbName, pool };
  }

  beforeAll(async () => {
    await adminPool.query("SELECT 1");
  });

  afterAll(async () => {
    const keys = await redis.keys("*identity:avatar:upload:*");
    if (keys.length > 0) await redis.del(...keys);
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

  it("0000-0036 历史账户升级至 0037 零数据丢失，avatar_url 为空且支持上传、覆盖、注销清除", async () => {
    const { pool } = await createScratchDb("legacy");
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "hp-av-0036-"));
    try {
      await fs.mkdir(path.join(tempDir, "meta"), { recursive: true });
      const files = await fs.readdir(FULL_DRIZZLE_DIR);
      for (const file of files) {
        const match = /^(\d{4})_.*\.sql$/.exec(file);
        if (match && Number(match[1]) <= 36) {
          await fs.copyFile(path.join(FULL_DRIZZLE_DIR, file), path.join(tempDir, file));
        }
      }
      const journal = JSON.parse(
        await fs.readFile(path.join(FULL_DRIZZLE_DIR, "meta", "_journal.json"), "utf8")
      ) as { version: string; dialect: string; entries: Array<{ idx: number }> };
      journal.entries = journal.entries.filter((e) => e.idx <= 36);
      await fs.writeFile(path.join(tempDir, "meta", "_journal.json"), JSON.stringify(journal, null, 2));

      await runMigrationsWithLock(pool, { migrationsFolder: tempDir, onlineMigrations: [] });

      // 写入历史账户（升级前无 avatar_url 列与 account_avatars 表）
      const inserted = await pool.query<{ id: number }>(
        `INSERT INTO accounts (public_id, username, username_lower, email, email_lower, trust_level, role)
         VALUES ('avlegacy0001', 'legacy_user', 'legacy_user', 'legacy@example.com', 'legacy@example.com', 2, 'member')
         RETURNING id`
      );
      const accountId = inserted.rows[0]!.id;

      // 升级至完整 0037
      await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
      // 验证幂等重跑
      await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });

      const afterUpgrade = await pool.query<{ username: string; avatar_url: string | null }>(
        `SELECT username, avatar_url FROM accounts WHERE id = $1`,
        [accountId]
      );
      expect(afterUpgrade.rows[0]).toEqual({ username: "legacy_user", avatar_url: null });

      const db = createDatabase(pool);
      expect(await getPublicAccountAvatarBinary(db, "avlegacy0001")).toBeNull();

      // 上传与替换保持单行无残留
      const png1 = await sharp({
        create: { width: 300, height: 300, channels: 4, background: { r: 30, g: 64, b: 175, alpha: 1 } },
      })
        .png()
        .toBuffer();
      const mailAdapter = new FakeMailAdapter();
      const turnstileAdapter = new FakeTurnstileAdapter();
      const first = await uploadAccountAvatar(
        { db, redis, mailAdapter, turnstileAdapter },
        { accountId, accountPublicId: "avlegacy0001", buffer: new Uint8Array(png1) }
      );

      const png2 = await sharp({
        create: { width: 300, height: 300, channels: 4, background: { r: 5, g: 150, b: 105, alpha: 1 } },
      })
        .png()
        .toBuffer();
      const second = await uploadAccountAvatar(
        { db, redis, mailAdapter, turnstileAdapter },
        { accountId, accountPublicId: "avlegacy0001", buffer: new Uint8Array(png2) }
      );
      expect(second.version).not.toBe(first.version);

      const countRes = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM account_avatars WHERE account_id = $1`,
        [accountId]
      );
      expect(countRes.rows[0]?.cnt).toBe("1");

      // 注销账号须先重验证；重验证通过后同步清理 account_avatars 并清空 avatar_url
      const sessionPublicId = `sess_av_${crypto.randomBytes(6).toString("hex")}`;
      await expect(
        deleteAccount({ db, redis }, { accountId, sessionPublicId })
      ).rejects.toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });

      await markSessionReauthenticated({ redis }, sessionPublicId);
      await deleteAccount({ db, redis }, { accountId, sessionPublicId });
      const deletedRow = await pool.query<{ avatar_url: string | null; deleted_at: Date | null }>(
        `SELECT avatar_url, deleted_at FROM accounts WHERE id = $1`,
        [accountId]
      );
      expect(deletedRow.rows[0]?.deleted_at).not.toBeNull();
      expect(deletedRow.rows[0]?.avatar_url).toBeNull();
      expect(
        (await pool.query(`SELECT 1 FROM account_avatars WHERE account_id = $1`, [accountId])).rowCount
      ).toBe(0);
      expect(await getPublicAccountAvatarBinary(db, "avlegacy0001")).toBeNull();
    } finally {
      await pool.end();
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("pg_dump -Fc 与 pg_restore 备份恢复后 accounts.avatar_url 与 WebP 二进制字节级一致", async () => {
    const src = await createScratchDb("bk_src");
    const dst = await createScratchDb("bk_dst");
    const containerDumpPath = `/tmp/hp_av_dump_${crypto.randomBytes(4).toString("hex")}.dump`;
    const containerName = "wwwhellopitcom-postgres_test-1";
    const pgUser = new URL(BASE_TEST_DB_URL).username || "hellopit_test";
    const pgPass = new URL(BASE_TEST_DB_URL).password || "hellopit_test";
    try {
      await runMigrationsWithLock(src.pool, { migrationsFolder: FULL_DRIZZLE_DIR });
      const srcDb = createDatabase(src.pool);

      const inserted = await src.pool.query<{ id: number }>(
        `INSERT INTO accounts (public_id, username, username_lower, email, email_lower, trust_level, role)
         VALUES ('avbackup0001', 'backup_user', 'backup_user', 'backup@example.com', 'backup@example.com', 1, 'member')
         RETURNING id`
      );
      const accountId = inserted.rows[0]!.id;

      const png = await sharp({
        create: { width: 280, height: 280, channels: 4, background: { r: 217, g: 119, b: 6, alpha: 1 } },
      })
        .png()
        .toBuffer();
      const uploaded = await uploadAccountAvatar(
        {
          db: srcDb,
          redis,
          mailAdapter: new FakeMailAdapter(),
          turnstileAdapter: new FakeTurnstileAdapter(),
        },
        { accountId, accountPublicId: "avbackup0001", buffer: new Uint8Array(png) }
      );
      const srcBin = await getPublicAccountAvatarBinary(srcDb, "avbackup0001");
      expect(srcBin).not.toBeNull();
      const srcSha = crypto.createHash("sha256").update(srcBin!.buffer).digest("hex");

      await execFileAsync("docker", [
        "exec",
        "-e",
        `PGPASSWORD=${pgPass}`,
        containerName,
        "pg_dump",
        "-U",
        pgUser,
        "-d",
        src.dbName,
        "-Fc",
        "-f",
        containerDumpPath,
      ]);

      await execFileAsync("docker", [
        "exec",
        "-e",
        `PGPASSWORD=${pgPass}`,
        containerName,
        "pg_restore",
        "-U",
        pgUser,
        "-d",
        dst.dbName,
        "--no-owner",
        "--no-privileges",
        containerDumpPath,
      ]);

      const dstDb = createDatabase(dst.pool);
      const dstAccount = await dst.pool.query<{ avatar_url: string | null }>(
        `SELECT avatar_url FROM accounts WHERE public_id = 'avbackup0001'`
      );
      expect(dstAccount.rows[0]?.avatar_url).toBe(uploaded.avatarUrl);

      const dstBin = await getPublicAccountAvatarBinary(dstDb, "avbackup0001");
      expect(dstBin).not.toBeNull();
      expect(dstBin!.version).toBe(uploaded.version);
      expect(dstBin!.contentType).toBe("image/webp");
      const dstSha = crypto.createHash("sha256").update(dstBin!.buffer).digest("hex");
      expect(dstSha).toBe(srcSha);
    } finally {
      await execFileAsync("docker", ["exec", containerName, "rm", "-f", containerDumpPath]).catch(
        () => undefined
      );
      await src.pool.end();
      await dst.pool.end();
    }
  });
});
