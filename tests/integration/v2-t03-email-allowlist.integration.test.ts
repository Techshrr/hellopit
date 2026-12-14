import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addEmailDomainAllowlistEntry,
  assertEmailDomainAllowed,
  bootstrapEmailDomainAllowlist,
  evaluateEmailDomainAllowance,
  IdentityError,
  listEmailDomainAllowlist,
  registerWithEmail,
  removeEmailDomainAllowlistEntry,
} from "@/modules/identity";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { getEnv } from "@/shared/env";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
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

describe("V2-T03 全站中央邮箱域名白名单、受控引导 CLI 与审计集成测试", () => {
  let adminPool: Pool;
  const redis = createRedisClient(redisUrl);
  const createdDbs: string[] = [];

  async function createScratchDb(prefix: string): Promise<{ dbName: string; url: string; pool: Pool }> {
    const dbName = `hp_t03_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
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
    await redis.quit().catch(() => redis.disconnect());
    await adminPool.end();
  });

  it("空表迁移不预置任何允许域名（EMPTY_ALLOWLIST -> DENY），且只能通过受控 CLI 引导写入", async () => {
    const { pool, url } = await createScratchDb("empty_cli");
    const db = createDatabase(pool);
    try {
      // 1. 全新库必须为空（0 条默认域名）与 Default Deny
      const before = await listEmailDomainAllowlist(db);
      expect(before.entries).toHaveLength(0);

      const decision = await evaluateEmailDomainAllowance({ db, redis }, "alice@example.com");
      expect(decision).toEqual({
        allowed: false,
        status: "EMPTY_ALLOWLIST",
        normalizedDomain: "example.com",
      });

      await expect(
        assertEmailDomainAllowed({ db, redis }, "alice@example.com")
      ).rejects.toMatchObject({
        code: "EMAIL_DOMAIN_NOT_ALLOWED",
        status: 403,
      });

      // 2. 通过受控 CLI `db:bootstrap-allowlist` 写入初始允许域（含 IDNA 域）
      const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
      const cliRes = spawnSync(
        pnpmCmd,
        [
          "db:bootstrap-allowlist",
          "--domains",
          "Example.COM,bücher.example",
          "--actor",
          "ops-deployer",
          "--reason",
          "V2-T03-init-ticket-001",
        ],
        {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            DATABASE_URL: url,
            REDIS_URL: redisUrl,
          },
          shell: process.platform === "win32",
          encoding: "utf8",
        }
      );
      expect(cliRes.status).toBe(0);

      // 3. 验证写入与审计记录
      const after = await listEmailDomainAllowlist(db);
      expect(after.entries.map((e) => e.normalizedDomain)).toEqual([
        "example.com",
        "xn--bcher-kva.example",
      ]);
      expect(after.audits.length).toBeGreaterThanOrEqual(2);
      expect(after.audits.every((a) => a.source === "bootstrap_cli" && a.actorLabel === "ops-deployer")).toBe(
        true
      );

      // 4. 数据库触发器必须阻断对 email_domain_allowlist_audits 的 UPDATE/DELETE
      const auditId = after.audits[0]!.publicId;
      await expect(
        pool.query(`UPDATE email_domain_allowlist_audits SET reason = 'tampered' WHERE public_id = $1`, [
          auditId,
        ])
      ).rejects.toThrow(/append-only/i);
      await expect(
        pool.query(`DELETE FROM email_domain_allowlist_audits WHERE public_id = $1`, [auditId])
      ).rejects.toThrow(/append-only/i);
    } finally {
      await pool.end();
    }
  }, 60_000);

  it("禁止清空最后一条白名单或使所有活跃 Admin 失去允许域（409），且平台 MAIL_FROM 发信域完全隔离", async () => {
    const { pool } = await createScratchDb("anti_lockout");
    const db = createDatabase(pool);
    const mailAdapter = new FakeMailAdapter();
    try {
      await bootstrapEmailDomainAllowlist(
        { db, redis },
        {
          domains: ["admin-only.example"],
          actorLabel: "test-setup",
          reason: "init admin domain",
          source: "test_setup",
        }
      );

      // 注册并激活一个 Admin 账号（使用 admin-only.example，而系统 MAIL_FROM 为 noreply@hellopit.local）
      const env = getEnv();
      expect(env.MAIL_FROM).toContain("hellopit.local");
      await registerWithEmail(
        {
          db,
          redis,
          mailAdapter,
          turnstileAdapter: new FakeTurnstileAdapter(),
        },
        {
          email: "root@admin-only.example",
          username: "rootadmin01",
          password: "StrongPassword123!",
          turnstileToken: "ok",
          remoteIp: "10.60.0.1",
        }
      );
      // 发信必须成功且 MAIL_FROM (hellopit.local) 不被用户白名单拦截
      expect(mailAdapter.sentMessages).toHaveLength(1);
      expect(mailAdapter.sentMessages[0]?.to).toBe("root@admin-only.example");
      expect(env.MAIL_FROM).toContain("hellopit.local");

      const acctRows = await pool.query<{ id: number }>(
        `UPDATE accounts SET role = 'admin', email_verified_at = now() WHERE username_lower = 'rootadmin01' RETURNING id`
      );
      const adminId = acctRows.rows[0]!.id;

      // 1. 尝试直接删除全站唯一一条允许域名 -> 409 ALLOWLIST_CANNOT_BE_EMPTIED
      await expect(
        removeEmailDomainAllowlistEntry(
          { db, redis },
          {
            actorAccountId: adminId,
            actorUsername: "rootadmin01",
            domain: "admin-only.example",
            reason: "try emptying",
          }
        )
      ).rejects.toMatchObject({
        code: "ALLOWLIST_CANNOT_BE_EMPTIED",
        status: 409,
      });

      // 2. 新增备用域名 backup.example（但全站活跃 Admin 仍在 admin-only.example）
      await addEmailDomainAllowlistEntry(
        { db, redis },
        {
          actorAccountId: adminId,
          actorUsername: "rootadmin01",
          domain: "backup.example",
          reason: "add backup domain",
        }
      );

      // 3. 此时删除 admin-only.example 会导致全站所有活跃 Admin 失去可用域名 -> 仍必须抛 409 拦截
      let caught: unknown = null;
      try {
        await removeEmailDomainAllowlistEntry(
          { db, redis },
          {
            actorAccountId: adminId,
            actorUsername: "rootadmin01",
            domain: "admin-only.example",
            reason: "lockout test",
          }
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(IdentityError);
      expect((caught as IdentityError).code).toBe("ALLOWLIST_CANNOT_BE_EMPTIED");
      expect((caught as IdentityError).status).toBe(409);

      // 4. 删除无活跃 Admin 使用的 backup.example 允许成功
      const removed = await removeEmailDomainAllowlistEntry(
        { db, redis },
        {
          actorAccountId: adminId,
          actorUsername: "rootadmin01",
          domain: "backup.example",
          reason: "cleanup backup",
        }
      );
      expect(removed).toEqual({ normalizedDomain: "backup.example", removed: true });
    } finally {
      await pool.end();
    }
  });
});
