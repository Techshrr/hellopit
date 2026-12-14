import crypto from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  batchAddEmailDomainAllowlistEntries,
  completeInitialAdminSetup,
  getSystemInitializationStatus,
  isEmailAllowlistConfigured,
  issueSetupBootstrapToken,
  listEmailDomainAllowlist,
  loginWithPassword,
  registerWithEmail,
  removeEmailDomainAllowlistEntry,
} from "@/modules/identity";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

describe("RC 首位 Super Admin 受控初始化、管理员用户名登录与后台白名单管理集成测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_rc_setup_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  const pool = new Pool({ connectionString: scratchDbUrl });
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    await runMigrationsWithLock(pool);
  });

  afterAll(async () => {
    await redis.quit().catch(() => redis.disconnect());
    await pool.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  it("完整覆盖：空白名单初始化 -> 一次性 Setup Token 消费作废 -> Admin 用户名登录 -> 后台批量白名单与普通用户严禁旁路", async () => {
    // 1. 全新安装库：未初始化且白名单为空（EMPTY_ALLOWLIST -> DENY）
    const initBefore = await getSystemInitializationStatus(db);
    expect(initBefore).toEqual({
      initialized: false,
      adminCount: 0,
      allowlistConfigured: false,
      hasPendingSetupToken: false,
    });
    expect(await isEmailAllowlistConfigured(db)).toBe(false);

    // 2. 签发一次性初始化凭证（DB 仅存 SHA-256 哈希，不存明文）
    const issued = await issueSetupBootstrapToken(db, { issuedBy: "rc-setup-test" });
    expect(issued.rawSetupToken.length).toBeGreaterThanOrEqual(32);

    const tokenRow = await pool.query<{ token_hash: string }>(
      `SELECT token_hash FROM setup_bootstrap_tokens WHERE public_id = $1`,
      [issued.publicId]
    );
    expect(tokenRow.rows[0]?.token_hash).not.toBe(issued.rawSetupToken);
    expect(tokenRow.rows[0]?.token_hash).toHaveLength(64);

    // 3. 消费凭证创建首位 Super Admin（无需事先配白名单）
    const setupSession = await completeInitialAdminSetup(
      { db, redis },
      {
        setupToken: issued.rawSetupToken,
        username: "rc_super_admin",
        password: "SuperAdmin!2026",
        remoteIp: "10.90.0.1",
      }
    );
    expect(setupSession.user.role).toBe("admin");
    expect(setupSession.user.trustLevel).toBe(7);

    // 4. 一次性凭证已作废，二次使用或二次签发均被阻断
    await expect(
      completeInitialAdminSetup(
        { db, redis },
        {
          setupToken: issued.rawSetupToken,
          username: "rc_super_admin_2",
          password: "SuperAdmin!2026",
          remoteIp: "10.90.0.2",
        }
      )
    ).rejects.toThrow(/已完成初始化/);
    await expect(issueSetupBootstrapToken(db, { issuedBy: "attacker" })).rejects.toThrow(/已完成/);

    // 5. 空白名单态下：管理员仍可通过用户名 + 密码登录后台，而普通用户注册仍被严格拦截
    const adminLogin = await loginWithPassword(
      { db, redis, mailAdapter, turnstileAdapter },
      { email: "rc_super_admin", password: "SuperAdmin!2026", remoteIp: "10.90.0.3" }
    );
    expect(adminLogin.user.username).toBe("rc_super_admin");
    expect(adminLogin.user.role).toBe("admin");

    await expect(
      registerWithEmail(
        { db, redis, mailAdapter, turnstileAdapter },
        {
          email: "member1@example.com",
          username: "rc_member_1",
          password: "Password!234",
          turnstileToken: "pass",
          remoteIp: "10.90.0.4",
        }
      )
    ).rejects.toThrow(/暂未开放/);

    // 6. 管理员通过后台批量添加白名单（含去重、搜索过滤、操作人与审计）
    const adminIdRes = await pool.query<{ id: number }>(
      `SELECT id FROM accounts WHERE public_id = $1`,
      [adminLogin.user.publicId]
    );
    const adminInternalId = adminIdRes.rows[0]!.id;

    const batchRes = await batchAddEmailDomainAllowlistEntries(
      { db, redis },
      {
        actorAccountId: adminInternalId,
        actorUsername: "rc_super_admin",
        domains: ["example.com", "EXAMPLE.COM", "corp.example.org"],
        reason: "RC 管理员首次登录后台配置初始白名单",
      }
    );
    expect(batchRes.entries.map((e) => e.normalizedDomain)).toEqual([
      "example.com",
      "corp.example.org",
    ]);
    expect(batchRes.skippedCount).toBe(1);
    expect(await isEmailAllowlistConfigured(db)).toBe(true);

    // 搜索过滤与操作人溯源
    const filtered = await listEmailDomainAllowlist(db, { q: "corp", status: "enabled" });
    expect(filtered.entries).toHaveLength(1);
    expect(filtered.entries[0]?.normalizedDomain).toBe("corp.example.org");
    expect(filtered.entries[0]?.createdByUsername).toBe("rc_super_admin");

    // 7. 添加后普通用户立刻可以按白名单注册；但普通 Member 尝试用户名登录必须返回统一 401（防白名单旁路）
    await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter },
      {
        email: "member1@example.com",
        username: "rc_member_1",
        password: "Password!234",
        turnstileToken: "pass",
        remoteIp: "10.90.0.5",
      }
    );
    await expect(
      loginWithPassword(
        { db, redis, mailAdapter, turnstileAdapter },
        { email: "rc_member_1", password: "Password!234", remoteIp: "10.90.0.6" }
      )
    ).rejects.toThrow(/邮箱或密码错误/);

    // 8. 测试引导管理员存在时仍不允许删空全站最后一条启用域名，但允许删掉多余域名留下 1 条
    await removeEmailDomainAllowlistEntry(
      { db, redis },
      {
        actorAccountId: adminInternalId,
        actorUsername: "rc_super_admin",
        domain: "corp.example.org",
        reason: "保留 example.com 作为唯一默认测试域",
      }
    );
    await expect(
      removeEmailDomainAllowlistEntry(
        { db, redis },
        {
          actorAccountId: adminInternalId,
          actorUsername: "rc_super_admin",
          domain: "example.com",
          reason: "试图删空最后一条域名",
        }
      )
    ).rejects.toThrow(/禁止清空全站最后一条/);
  });
});
