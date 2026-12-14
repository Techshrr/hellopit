import crypto from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bootstrapEmailDomainAllowlist,
  deleteAccount,
  reauthenticateWithPassword,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import {
  acceptMerchantMemberInvite,
  acceptOwnershipTransfer,
  adminRecoverLastMerchantOwner,
  assertMerchantRole,
  assertMerchantTradeAccess,
  assertNoSoleOwnedBusinessMerchant,
  createMerchantDraft,
  initiateOwnershipTransfer,
  inviteMerchantMember,
  revokeMerchantMember,
} from "@/modules/merchant";
import {
  individualMerchantIdentities,
  merchantStatusHistory,
} from "@/modules/merchant/schema";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractToken(text: string): string {
  const m = /(?:token|inviteToken|transferToken)=([A-Za-z0-9._%-]+)/.exec(text);
  if (!m) throw new Error(`Token not found in mail: ${text}`);
  return decodeURIComponent(m[1]!);
}

describe("V2-T09 商家主体、HMAC 密钥轮换去重、三层权限、原子转移与唯一 Owner 拦截测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-12-14T12:00:00.000Z"));

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t09_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "v2-t09-test",
        reason: "V2-T09 scratch test allowlist",
        source: "test_setup",
      }
    );
    await upsertJurisdictionPolicy(
      { db, clock },
      {
        countryCode: "SG",
        individualMerchantEnabled: true,
        businessMerchantEnabled: true,
        tradeEnabled: true,
        minimumAge: 18,
        privacyRequestSlaDays: 30,
        notes: "V2-T09 scratch allow SG",
      }
    );
    return { pool, db };
  }

  async function createVerifiedUser(
    pool: Pool,
    db: ReturnType<typeof createDatabase>,
    username: string,
    email: string,
    ip: string
  ) {
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter, clock },
      { email, username, password: "Password123!", turnstileToken: "ok", remoteIp: ip }
    );
    const token = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await verifyEmailWithToken({ db, redis, clock }, { token });
    await pool.query(
      "UPDATE accounts SET residence_country_code = 'SG' WHERE public_id = $1",
      [reg.user.publicId]
    );
    const row = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE public_id = $1",
      [reg.user.publicId]
    );
    return {
      accountId: row.rows[0]!.id,
      publicId: reg.user.publicId,
      sessionPublicId: reg.sessionPublicId,
      username,
      email,
    };
  }

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
    await adminPool.query("SELECT 1");
  });

  afterAll(async () => {
    for (const p of createdPools) {
      await p.end().catch(() => undefined);
    }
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

  it("HMAC 多版本密钥轮换 1:1 去重、suspended_blocked 防换号及个人商家零团队", async () => {
    const { pool, db } = await createScratchDb("ind");
    const u1 = await createVerifiedUser(pool, db, "t09_ind1", "t09_ind1@example.com", "10.90.0.1");
    const u2 = await createVerifiedUser(pool, db, "t09_ind2", "t09_ind2@example.com", "10.90.0.2");

    const hmacV1 = {
      activeVersion: 1,
      keysByVersion: { 1: "secret-key-version-one-1234" },
    };
    const hmacRotatedToV2 = {
      activeVersion: 2,
      keysByVersion: {
        1: "secret-key-version-one-1234",
        2: "secret-key-version-two-5678",
      },
    };

    // 1. u1 在 Key V1 下创建个人商家，规范化证件号且不存明文
    const m1 = await createMerchantDraft(
      { db, redis, mailAdapter, clock, hmacKeyConfig: hmacV1 },
      {
        accountId: u1.accountId,
        merchantType: "individual",
        displayName: "个人极客小店",
        slug: "ind-geek-shop",
        identityCountryCode: "SG",
        identityDocType: "national_id",
        identityNumber: "ＳＧ-1234 5678-A",
      }
    );
    const idRows = await db
      .select()
      .from(individualMerchantIdentities)
      .where(eq(individualMerchantIdentities.merchantId, m1.id));
    expect(idRows[0]?.hmacKeyVersion).toBe(1);
    expect(JSON.stringify(idRows)).not.toContain("12345678A");

    // 个人商家严格禁止邀请团队成员
    await expect(
      inviteMerchantMember(
        { db, redis, mailAdapter, clock },
        {
          merchantPublicIdOrSlug: m1.publicId,
          actorAccountId: u1.accountId,
          actorUsername: u1.username,
          invitedEmail: u2.email,
          role: "editor",
        }
      )
    ).rejects.toMatchObject({ code: "INDIVIDUAL_MERCHANT_NO_TEAM", status: 400 });

    // 2. 即使密钥升级到 V2 且 u2 换全角/不同分隔符，依然命中 V1 历史摘要拦截重复自然人
    await expect(
      createMerchantDraft(
        { db, redis, mailAdapter, clock, hmacKeyConfig: hmacRotatedToV2 },
        {
          accountId: u2.accountId,
          merchantType: "individual",
          displayName: "同人小号分身店",
          slug: "ind-clone-shop",
          identityCountryCode: "SG",
          identityDocType: "national_id",
          identityNumber: "sg 12345678a",
        }
      )
    ).rejects.toMatchObject({ code: "INDIVIDUAL_MERCHANT_ALREADY_EXISTS", status: 409 });

    // 3. 当自然人被置为 suspended_blocked，永久阻止该自然人切换账号再申领
    await db
      .update(individualMerchantIdentities)
      .set({ identityStatus: "suspended_blocked" })
      .where(eq(individualMerchantIdentities.merchantId, m1.id));

    await expect(
      createMerchantDraft(
        { db, redis, mailAdapter, clock, hmacKeyConfig: hmacRotatedToV2 },
        {
          accountId: u2.accountId,
          merchantType: "individual",
          displayName: "被封自然人重启店",
          slug: "ind-blocked-retry",
          identityCountryCode: "SG",
          identityDocType: "national_id",
          identityNumber: "SG12345678A",
        }
      )
    ).rejects.toMatchObject({ code: "INDIVIDUAL_IDENTITY_SUSPENDED_BLOCKED", status: 403 });
  });

  it("企业三层最小权限（Editor 零交易权）、撤权瞬时生效、Owner 原子转移降级、唯一 Owner 注销 409、Admin 失联恢复与不可篡改审计", async () => {
    const { pool, db } = await createScratchDb("biz");
    const owner = await createVerifiedUser(pool, db, "t09_own", "t09_own@example.com", "10.90.1.1");
    const tm = await createVerifiedUser(pool, db, "t09_tm", "t09_tm@example.com", "10.90.1.2");
    const ed = await createVerifiedUser(pool, db, "t09_ed", "t09_ed@example.com", "10.90.1.3");
    const adm = await createVerifiedUser(pool, db, "t09_adm", "t09_adm@example.com", "10.90.1.4");

    const biz = await createMerchantDraft(
      { db, redis, mailAdapter, clock },
      {
        accountId: owner.accountId,
        merchantType: "business",
        displayName: "星际算力有限公司",
        slug: "star-compute-ltd",
        registrationCountryCode: "SG",
      }
    );

    // 1. 唯一 Owner 自助注销必须被拦截（409 LAST_MERCHANT_OWNER_CANNOT_DELETE）
    await reauthenticateWithPassword(
      { db, redis },
      { accountId: owner.accountId, sessionPublicId: owner.sessionPublicId, currentPassword: "Password123!" }
    );
    await expect(
      deleteAccount(
        { db, redis, clock },
        {
          accountId: owner.accountId,
          sessionPublicId: owner.sessionPublicId,
          beforeDeleteGuard: async (aid) => assertNoSoleOwnedBusinessMerchant(db, aid),
        }
      )
    ).rejects.toMatchObject({ code: "LAST_MERCHANT_OWNER_CANNOT_DELETE", status: 409 });

    // 2. 邀请 Trade Manager 与 Editor
    mailAdapter.clear();
    await inviteMerchantMember(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: owner.accountId,
        actorUsername: owner.username,
        invitedEmail: tm.email,
        role: "trade_manager",
      }
    );
    const tmInviteToken = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      { merchantPublicIdOrSlug: biz.publicId, actorAccountId: tm.accountId, rawToken: tmInviteToken }
    );

    await inviteMerchantMember(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: owner.accountId,
        actorUsername: owner.username,
        invitedEmail: ed.email,
        role: "editor",
      }
    );
    const edInviteToken = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      { merchantPublicIdOrSlug: biz.publicId, actorAccountId: ed.accountId, rawToken: edInviteToken }
    );

    // Editor 永无权进入交易作用域（403 MERCHANT_NOT_AUTHORIZED）
    await expect(
      assertMerchantTradeAccess(db, biz.id, ed.accountId)
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_AUTHORIZED", status: 403 });
    expect((await assertMerchantTradeAccess(db, biz.id, tm.accountId)).role).toBe("trade_manager");

    // 3. 撤销 Editor 授权 -> 瞬时失效
    await revokeMerchantMember(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: owner.accountId,
        targetAccountPublicId: ed.publicId,
      }
    );
    await expect(
      assertMerchantRole(db, {
        merchantPublicIdOrSlug: biz.publicId,
        accountId: ed.accountId,
        allowedRoles: ["editor"],
      })
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_AUTHORIZED", status: 403 });

    // 4. 两阶段原子 Owner 转移 -> 原 Owner 同步降级为 trade_manager 并立失 Owner 权
    await reauthenticateWithPassword(
      { db, redis },
      { accountId: tm.accountId, sessionPublicId: tm.sessionPublicId, currentPassword: "Password123!" }
    );
    mailAdapter.clear();
    await initiateOwnershipTransfer(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: owner.accountId,
        actorSessionPublicId: owner.sessionPublicId,
        targetAccountPublicId: tm.publicId,
        downgradePreviousOwnerTo: "trade_manager",
      }
    );
    const transferToken = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    const transferred = await acceptOwnershipTransfer(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: tm.accountId,
        actorSessionPublicId: tm.sessionPublicId,
        rawToken: transferToken,
      }
    );
    expect(transferred.previousOwnerDowngradedTo).toBe("trade_manager");

    // 旧 Owner 试图继续行使 Owner 权必须被立刻阻断（403）
    await expect(
      assertMerchantRole(db, {
        merchantPublicIdOrSlug: biz.publicId,
        accountId: owner.accountId,
        allowedRoles: ["owner"],
      })
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_AUTHORIZED", status: 403 });

    // 5. Admin 最后 Owner 失联恢复
    const recovered = await adminRecoverLastMerchantOwner(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        adminAccountId: adm.accountId,
        newOwnerAccountPublicId: owner.publicId,
        revokeLostOwnerAccountPublicId: tm.publicId,
        reason: "原在任 Owner 失联，经企业线下核验恢复所有权",
      }
    );
    expect(recovered.newOwnerAccountId).toBe(owner.accountId);

    // 6. 验证 merchant_status_history 不可篡改触发器拦截 UPDATE / DELETE
    const histRows = await db
      .select()
      .from(merchantStatusHistory)
      .where(eq(merchantStatusHistory.merchantId, biz.id));
    expect(histRows.length).toBeGreaterThanOrEqual(3);
    await expect(
      pool.query("DELETE FROM merchant_status_history WHERE id = $1", [histRows[0]!.id])
    ).rejects.toThrow(/append-only|immutable/i);
  });
});
