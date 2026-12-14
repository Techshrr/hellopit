import crypto from "node:crypto";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bootstrapEmailDomainAllowlist,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import {
  adminReadMerchantEvidence,
  adminReviewMerchantApplication,
  adminSetMerchantOperatingStatus,
  createMerchantDraft,
  getMerchantByPublicIdOrSlug,
  MERCHANT_EVIDENCE_PURGE_JOB_NAME,
  MERCHANT_EXPIRE_SCAN_JOB_NAME,
  MERCHANT_EXPIRING_SCAN_JOB_NAME,
  submitMerchantApplication,
  uploadMerchantEvidence,
  withdrawMerchantVerification,
} from "@/modules/merchant";
import {
  individualMerchantIdentities,
  merchantEvidenceAccessLogs,
  merchantEvidences,
} from "@/modules/merchant/schema";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeObjectStorageAdapter } from "@/shared/adapters/object-storage";
import { FakeClock } from "@/shared/clock";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { outboxEvents } from "@/shared/outbox/schema";
import { createRedisClient } from "@/shared/redis";
import { executeWorkerJobPayload } from "@/worker/jobs";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9._%-]+)/.exec(text);
  if (!m) throw new Error(`Missing token in mail: ${text}`);
  return decodeURIComponent(m[1]!);
}

// 最小合法 PNG 魔数载荷（1x1 PNG 头部 + 数据）
const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00,
]);

describe("V2-T10 商家认证流、私有加密敏件隔离与到期提醒/过期/清理 Worker 集成测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t10_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    const clock = new FakeClock(new Date("2026-01-01T00:00:00.000Z"));
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "t10-setup",
        reason: "V2-T10 scratch allowlist",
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
        notes: "V2-T10 allow SG",
      }
    );
    return { pool, db, clock };
  }

  async function createVerifiedUser(
    pool: Pool,
    db: ReturnType<typeof createDatabase>,
    clock: FakeClock,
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
    await pool.query("UPDATE accounts SET residence_country_code = 'SG' WHERE public_id = $1", [
      reg.user.publicId,
    ]);
    const row = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE public_id = $1",
      [reg.user.publicId]
    );
    return { accountId: row.rows[0]!.id, publicId: reg.user.publicId, username, email };
  }

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
    await adminPool.query("SELECT 1");
  });

  afterAll(async () => {
    for (const p of createdPools) await p.end().catch(() => undefined);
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

  it("私有敏件与 V1 公开桶物理隔离且 AES-GCM 密文存储；补件重提、审批通过不改 TL、Worker 到期提醒幂等防重与到期/敏件清理", async () => {
    const { pool, db, clock } = await createScratchDb("flow");
    const privateBucket = new FakeObjectStorageAdapter("private-evidence://isolated");
    const v1PublicBucket = new FakeObjectStorageAdapter("https://cdn.hellopit.invalid");

    const owner = await createVerifiedUser(pool, db, clock, "t10_own", "t10_own@example.com", "10.10.0.1");
    const adm = await createVerifiedUser(pool, db, clock, "t10_adm", "t10_adm@example.com", "10.10.0.2");

    const ind = await createMerchantDraft(
      { db, redis, mailAdapter, clock },
      {
        accountId: owner.accountId,
        merchantType: "individual",
        displayName: "认证个人店",
        slug: "verified-ind-shop",
        identityCountryCode: "SG",
        identityDocType: "passport",
        identityNumber: "SG-P-998877",
      }
    );

    // 1. 拒收 SVG/非魔数文件；上传合法 PNG 加密入私有隔离桶，V1 公开桶为 0
    await expect(
      uploadMerchantEvidence(
        { db, redis, clock, evidenceStorage: privateBucket },
        {
          merchantPublicIdOrSlug: ind.publicId,
          actorAccountId: owner.accountId,
          evidenceType: "identity_supplement",
          bytes: new Uint8Array(Buffer.from("<svg><script>alert(1)</script></svg>")),
        }
      )
    ).rejects.toMatchObject({ code: "UNSUPPORTED_EVIDENCE_FORMAT", status: 400 });

    const ev = await uploadMerchantEvidence(
      { db, redis, clock, evidenceStorage: privateBucket, evidenceRetentionDays: 30 },
      {
        merchantPublicIdOrSlug: ind.publicId,
        actorAccountId: owner.accountId,
        evidenceType: "identity_supplement",
        bytes: SAMPLE_PNG_BYTES,
      }
    );
    expect(v1PublicBucket.size()).toBe(0);
    expect(privateBucket.size()).toBe(1);

    // 私有桶中存储的是密文，不包含原始 PNG 魔数头
    const evDb = await db
      .select()
      .from(merchantEvidences)
      .where(eq(merchantEvidences.publicId, ev.publicId));
    const rawStored = await privateBucket.getObject(evDb[0]!.objectKey);
    expect(rawStored).not.toBeNull();
    expect(Array.from(rawStored!.slice(0, 4))).not.toEqual([0x89, 0x50, 0x4e, 0x47]);

    // 2. 提交 -> NeedsInformation -> 补提 -> Verified（10天有效期用于测试 Worker）
    const sub1 = await submitMerchantApplication(
      { db, redis, clock },
      { merchantPublicIdOrSlug: ind.publicId, actorAccountId: owner.accountId, summaryNote: "首次提交" }
    );
    expect(sub1.status).toBe("Submitted");

    const needsInfo = await adminReviewMerchantApplication(
      { db, redis, clock },
      {
        applicationPublicId: sub1.publicId,
        reviewerAccountId: adm.accountId,
        decision: "needs_information",
        notes: "请补充清晰证件边角",
      }
    );
    expect(needsInfo.status).toBe("NeedsInformation");

    const sub2 = await submitMerchantApplication(
      { db, redis, clock },
      { merchantPublicIdOrSlug: sub1.merchantPublicId, actorAccountId: owner.accountId, summaryNote: "已补充清晰版本" }
    );
    expect(sub2.publicId).toBe(sub1.publicId);
    expect(sub2.status).toBe("Submitted");

    // Admin 查阅敏件强制落库审计并能完整解密还原 PNG 魔数
    const readEv = await adminReadMerchantEvidence(
      { db, redis, clock, evidenceStorage: privateBucket },
      { evidencePublicId: ev.publicId, adminAccountId: adm.accountId, reason: "人工比对证件清晰度" }
    );
    expect(Array.from(readEv.bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const accessLogs = await db
      .select()
      .from(merchantEvidenceAccessLogs)
      .where(eq(merchantEvidenceAccessLogs.evidenceId, evDb[0]!.id));
    expect(accessLogs).toHaveLength(1);

    const approved = await adminReviewMerchantApplication(
      { db, redis, clock, verificationValidityDays: 20 },
      {
        applicationPublicId: sub1.publicId,
        reviewerAccountId: adm.accountId,
        decision: "verified",
        notes: "核验一致，予以通过",
      }
    );
    expect(approved.status).toBe("Verified");
    expect(approved.operatingStatus).toBe("verified");

    // 严格校验：TL 绝不因商家认证自动升高！
    const acctTl = await pool.query<{ trust_level: number }>(
      "SELECT trust_level FROM accounts WHERE id = $1",
      [owner.accountId]
    );
    expect(acctTl.rows[0]?.trust_level).toBe(0);

    // 3. 快进至到期前第 5 天：提醒 Worker 跑两次仅入队 1 条 #16（防按天重复轰炸）
    clock.setNow(new Date("2026-01-16T00:00:00.000Z"));
    const rem1 = (await executeWorkerJobPayload(
      db,
      MERCHANT_EXPIRING_SCAN_JOB_NAME,
      undefined,
      { redis, clock }
    )) as { remindedCount: number };
    const rem2 = (await executeWorkerJobPayload(
      db,
      MERCHANT_EXPIRING_SCAN_JOB_NAME,
      undefined,
      { redis, clock }
    )) as { remindedCount: number };
    expect(rem1.remindedCount).toBe(1);
    expect(rem2.remindedCount).toBe(0);
    const expiringEvents = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, "merchant.verification.expiring.v1"));
    expect(expiringEvents).toHaveLength(1);

    // 4. 快进至过期后（+22 天）：Worker 自动转 Expired 并发送 #17
    clock.setNow(new Date("2026-01-23T00:00:00.000Z"));
    const expRes = (await executeWorkerJobPayload(
      db,
      MERCHANT_EXPIRE_SCAN_JOB_NAME,
      undefined,
      { redis, clock }
    )) as { expiredCount: number };
    expect(expRes.expiredCount).toBe(1);
    const merchNow = await getMerchantByPublicIdOrSlug(db, ind.publicId);
    expect(merchNow.operatingStatus).toBe("expired");

    // 5. 快进超留存期（35 天后）：Worker 物理清理加密敏件原件
    clock.setNow(new Date("2026-02-05T00:00:00.000Z"));
    const purged = (await executeWorkerJobPayload(
      db,
      MERCHANT_EVIDENCE_PURGE_JOB_NAME,
      undefined,
      { clock, evidenceStorage: privateBucket }
    )) as { purgedCount: number };
    expect(purged.purgedCount).toBe(1);
    expect(
      (await db.select().from(merchantEvidences).where(eq(merchantEvidences.publicId, ev.publicId)))[0]
        ?.purgedAt
    ).not.toBeNull();
    expect(privateBucket.size()).toBe(0);

    // 6. Admin 暂停个人商家 -> individual_merchant_identities.identity_status 同步标为 suspended_blocked
    await adminSetMerchantOperatingStatus(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: ind.publicId,
        adminAccountId: adm.accountId,
        nextStatus: "suspended",
        reason: "严重欺诈风险，依法暂停资格",
      }
    );
    const idCheck = await db
      .select()
      .from(individualMerchantIdentities)
      .where(and(eq(individualMerchantIdentities.merchantId, merchNow.id)));
    expect(idCheck[0]?.identityStatus).toBe("suspended_blocked");

    // Suspended 后不可再用主动退出绕过冻结
    await expect(
      withdrawMerchantVerification(
        { db, redis, clock },
        { merchantPublicIdOrSlug: ind.publicId, actorAccountId: owner.accountId, reason: "想退出洗白" }
      )
    ).rejects.toMatchObject({ code: "MERCHANT_SUSPENDED", status: 409 });
  });
});
