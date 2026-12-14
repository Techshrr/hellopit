import crypto from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTopic } from "@/modules/discussion";
import {
  bootstrapEmailDomainAllowlist,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import {
  acceptTradeIntent,
  cancelTradeTransaction,
  claimTransactionCompletion,
  confirmTransactionCompletion,
  createTradeIntent,
  getTradeTransactionDetail,
  listMyTradeTransactions,
  rejectCompletionClaim,
  TRADE_COMPLETION_TIMEOUT_JOB_NAME,
  withdrawCompletionClaim,
} from "@/modules/marketplace";
import { tradeTransactions } from "@/modules/marketplace/schema";
import {
  acceptMerchantMemberInvite,
  adminReviewMerchantApplication,
  createMerchantDraft,
  inviteMerchantMember,
  revokeMerchantMember,
  submitMerchantApplication,
} from "@/modules/merchant";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { dispatchPendingOutboxEvents } from "@/shared/outbox";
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
  const m = /(?:token|inviteToken)=([A-Za-z0-9._%-]+)/.exec(text);
  if (!m) throw new Error(`Missing token in mail: ${text}`);
  return decodeURIComponent(m[1]!);
}

describe("V2-T13 Trade Transaction 五态核心生命周期、双方完成确认、防同人双签与超时退回测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const createdRedises: ReturnType<typeof createRedisClient>[] = [];
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t13_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    const redis = createRedisClient(redisUrl, { keyPrefix: `${dbName}:` });
    createdRedises.push(redis);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    const clock = new FakeClock(new Date("2026-06-15T00:00:00.000Z"));
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "t13-setup",
        reason: "V2-T13 allowlist",
        source: "test_setup",
      }
    );
    await upsertJurisdictionPolicy(
      { db, clock },
      {
        countryCode: "JP",
        individualMerchantEnabled: true,
        businessMerchantEnabled: true,
        tradeEnabled: true,
        minimumAge: 18,
        privacyRequestSlaDays: 30,
        notes: "V2-T13 JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "t13-tab", name: "T13频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t13-tab", slug: "t13-trade", name: "T13交易", isTradeEnabled: true, sortOrder: 1 },
      ],
    });
    return { pool, db, redis, clock };
  }

  async function createVerifiedUser(
    db: ReturnType<typeof createDatabase>,
    pool: Pool,
    redis: ReturnType<typeof createRedisClient>,
    clock: FakeClock,
    username: string,
    trustLevel = 0
  ) {
    const email = `${username}@example.com`;
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter, clock },
      {
        email,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        remoteIp: `10.13.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
      }
    );
    const token = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await verifyEmailWithToken({ db, redis, clock }, { token });
    await pool.query(
      "UPDATE accounts SET residence_country_code = 'JP', trust_level = $1 WHERE public_id = $2",
      [trustLevel, reg.user.publicId]
    );
    const row = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE public_id = $1",
      [reg.user.publicId]
    );
    return { accountId: row.rows[0]!.id, publicId: reg.user.publicId, email, username };
  }

  async function createVerifiedBiz(
    db: ReturnType<typeof createDatabase>,
    redis: ReturnType<typeof createRedisClient>,
    clock: FakeClock,
    adminId: number,
    ownerId: number,
    slug: string
  ) {
    const m = await createMerchantDraft(
      { db, redis, mailAdapter, clock },
      {
        accountId: ownerId,
        merchantType: "business",
        displayName: `Biz ${slug}`,
        slug,
        registrationCountryCode: "JP",
        operatingCountryCode: "JP",
        legalName: `KK ${slug}`,
      }
    );
    const app = await submitMerchantApplication(
      { db, redis, clock },
      { actorAccountId: ownerId, merchantPublicIdOrSlug: m.publicId }
    );
    await adminReviewMerchantApplication(
      { db, redis, clock },
      {
        reviewerAccountId: adminId,
        applicationPublicId: app.publicId,
        decision: "verified",
        notes: "V2-T13 核验",
      }
    );
    return m;
  }

  async function drainOutbox(
    db: ReturnType<typeof createDatabase>,
    redis: ReturnType<typeof createRedisClient>,
    clock: FakeClock
  ) {
    for (let round = 0; round < 4; round += 1) {
      const dispatched = await dispatchPendingOutboxEvents(
        db,
        async (ev) => {
          await executeWorkerJobPayload(db, ev.eventType, ev.payload, {
            redis,
            mailAdapter,
            clock,
            appUrl: "http://localhost:3000",
          });
        },
        { clock, batchSize: 100 }
      );
      if (dispatched.claimed === 0) break;
    }
  }

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  });

  afterAll(async () => {
    for (const r of createdRedises) {
      await r.quit().catch(() => r.disconnect());
    }
    for (const pool of createdPools) {
      await pool.end().catch(() => undefined);
    }
    for (const dbName of createdDbs) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName]
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminPool.end();
  });

  it("完整验证声明->撤回->退回->防同人双签->双端并发确认Completed->超时退回不刷新last_meaningful_activity_at->单方取消与不可篡改触发器", async () => {
    const { pool, db, redis, clock } = await createScratchDb("lifecycle");
    const admin = await createVerifiedUser(db, pool, redis, clock, "t13_admin", 5);
    const sellerOwner = await createVerifiedUser(db, pool, redis, clock, "t13_s_own", 0);
    const sellerTm1 = await createVerifiedUser(db, pool, redis, clock, "t13_s_tm1", 0);
    const sellerTm2 = await createVerifiedUser(db, pool, redis, clock, "t13_s_tm2", 0);
    const sellerEditor = await createVerifiedUser(db, pool, redis, clock, "t13_s_ed", 0);
    const buyerOwner = await createVerifiedUser(db, pool, redis, clock, "t13_b_own", 0);
    const buyerTm = await createVerifiedUser(db, pool, redis, clock, "t13_b_tm", 0);
    const outsider = await createVerifiedUser(db, pool, redis, clock, "t13_outsider", 0);

    const sellerBiz = await createVerifiedBiz(db, redis, clock, admin.accountId, sellerOwner.accountId, "t13-seller-biz");
    const buyerBiz = await createVerifiedBiz(db, redis, clock, admin.accountId, buyerOwner.accountId, "t13-buyer-biz");

    for (const [biz, owner, user, role] of [
      [sellerBiz, sellerOwner, sellerTm1, "trade_manager"],
      [sellerBiz, sellerOwner, sellerTm2, "trade_manager"],
      [sellerBiz, sellerOwner, sellerEditor, "editor"],
      [buyerBiz, buyerOwner, buyerTm, "trade_manager"],
    ] as const) {
      await inviteMerchantMember(
        { db, redis, mailAdapter, clock },
        {
          merchantPublicIdOrSlug: biz.publicId,
          actorAccountId: owner.accountId,
          actorUsername: owner.username,
          invitedEmail: user.email,
          role,
        }
      );
      await acceptMerchantMemberInvite(
        { db, redis, clock },
        {
          merchantPublicIdOrSlug: biz.publicId,
          actorAccountId: user.accountId,
          rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
        }
      );
    }

    const topic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t13-trade",
        authorAccountId: sellerOwner.accountId,
        authorTrustLevel: 0,
        partyType: "merchant",
        merchantPublicId: sellerBiz.publicId,
        title: "企业云主机年度套餐",
        bodyMarkdown: "正规发票",
        trade: { tradeKind: "service", priceAmount: "1200", currency: "USD" },
      }
    );

    const intent1 = await createTradeIntent(
      { db, redis, clock },
      {
        topicPublicId: topic.publicId,
        actorAccountId: buyerOwner.accountId,
        requesterMerchantPublicId: buyerBiz.publicId,
      }
    );
    const { transaction: tx1Base } = await acceptTradeIntent(
      { db, redis, clock },
      { intentPublicId: intent1.publicId, actorAccountId: sellerTm1.accountId }
    );

    // Editor 与无关第三方一律 403，且在 listMyTradeTransactions 不可见
    expect(await listMyTradeTransactions(db, sellerEditor.accountId)).toHaveLength(0);
    await expect(
      getTradeTransactionDetail(db, tx1Base.publicId, sellerEditor.accountId)
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      getTradeTransactionDetail(db, tx1Base.publicId, outsider.accountId)
    ).rejects.toMatchObject({ status: 403 });

    // 1. 卖方员工 sellerTm1 发起完成声明 -> CompletionPending
    clock.advanceBy(10_000);
    const claimed1 = await claimTransactionCompletion(
      { db, redis, clock },
      { transactionPublicId: tx1Base.publicId, actorAccountId: sellerTm1.accountId, note: "服务已交付开通" }
    );
    expect(claimed1.status).toBe("CompletionPending");
    expect(claimed1.activePendingClaim).not.toBeNull();
    const claim1PublicId = claimed1.activePendingClaim!.publicId;

    // 铁律：CompletionPending 严禁直接跳 Cancelled
    await expect(
      cancelTradeTransaction(
        { db, redis, clock },
        { transactionPublicId: tx1Base.publicId, actorAccountId: buyerOwner.accountId, reason: "测试直跳" }
      )
    ).rejects.toMatchObject({ code: "COMPLETION_PENDING_CANNOT_CANCEL", status: 409 });

    // 撤权 sellerTm1 后，现 Trade Manager sellerTm2 接管撤回完成声明 -> 回到 InProgress
    await revokeMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: sellerBiz.publicId,
        actorAccountId: sellerOwner.accountId,
        targetAccountPublicId: sellerTm1.publicId,
      }
    );
    const withdrawn1 = await withdrawCompletionClaim(
      { db, redis, clock },
      { transactionPublicId: tx1Base.publicId, claimPublicId: claim1PublicId, actorAccountId: sellerTm2.accountId }
    );
    expect(withdrawn1.status).toBe("InProgress");
    expect(withdrawn1.activePendingClaim).toBeNull();

    // 2. 卖方再次声明 -> 买方无原因退回被拒(400)，带原因退回成功 -> 回到 InProgress
    clock.advanceBy(10_000);
    const claimed2 = await claimTransactionCompletion(
      { db, redis, clock },
      { transactionPublicId: tx1Base.publicId, actorAccountId: sellerTm2.accountId }
    );
    const claim2Id = claimed2.activePendingClaim!.publicId;

    await expect(
      rejectCompletionClaim(
        { db, redis, clock },
        {
          transactionPublicId: tx1Base.publicId,
          claimPublicId: claim2Id,
          actorAccountId: buyerOwner.accountId,
          reason: " ",
        }
      )
    ).rejects.toMatchObject({ code: "REASON_REQUIRED", status: 400 });

    const rejected2 = await rejectCompletionClaim(
      { db, redis, clock },
      {
        transactionPublicId: tx1Base.publicId,
        claimPublicId: claim2Id,
        actorAccountId: buyerOwner.accountId,
        reason: "还差额外配置文档未交付",
      }
    );
    expect(rejected2.status).toBe("InProgress");

    // 3. 超时退回测试：发起 claim3 后记录当时的 lastMeaningfulActivityAt，推进超过 72h 后执行超时 Worker
    clock.advanceBy(10_000);
    const claimed3 = await claimTransactionCompletion(
      { db, redis, clock },
      { transactionPublicId: tx1Base.publicId, actorAccountId: sellerOwner.accountId }
    );
    const activityAtBeforeTimeout = claimed3.lastMeaningfulActivityAt;

    clock.advanceBy(73 * 3600_000);
    const timeoutOutcome = (await executeWorkerJobPayload(
      db,
      TRADE_COMPLETION_TIMEOUT_JOB_NAME,
      {},
      { clock }
    )) as { timedOutCount: number };
    expect(timeoutOutcome.timedOutCount).toBe(1);

    const afterTimeoutDetail = await getTradeTransactionDetail(db, tx1Base.publicId, buyerOwner.accountId);
    expect(afterTimeoutDetail.status).toBe("InProgress");
    // 铁律：自动超时绝不推定完成，且严禁刷新 last_meaningful_activity_at！
    expect(afterTimeoutDetail.lastMeaningfulActivityAt).toBe(activityAtBeforeTimeout);
    expect(afterTimeoutDetail.claims[0]!.status).toBe("TimedOut");

    // 4. 防同人双签（SAME_ACTOR_DOUBLE_CONFIRM_FORBIDDEN）+ 双端并发确认防双完成
    clock.advanceBy(10_000);
    const claimed4 = await claimTransactionCompletion(
      { db, redis, clock },
      { transactionPublicId: tx1Base.publicId, actorAccountId: sellerTm2.accountId }
    );
    const claim4Id = claimed4.activePendingClaim!.publicId;

    // 模拟 sellerTm2 在交易建单后同时受邀进入买方企业并持有 trade_manager 权
    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: buyerBiz.publicId,
        actorAccountId: buyerOwner.accountId,
        actorUsername: buyerOwner.username,
        invitedEmail: sellerTm2.email,
        role: "trade_manager",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: buyerBiz.publicId,
        actorAccountId: sellerTm2.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );

    await expect(
      confirmTransactionCompletion(
        { db, redis, clock },
        {
          transactionPublicId: tx1Base.publicId,
          claimPublicId: claim4Id,
          actorAccountId: sellerTm2.accountId,
        }
      )
    ).rejects.toMatchObject({ code: "SAME_ACTOR_DOUBLE_CONFIRM_FORBIDDEN", status: 403 });

    // 买方两名合法授权人（buyerOwner 与 buyerTm）并发同时确认完成 -> 仅 1 次成功，不产生重复事件
    const dualConfirm = await Promise.allSettled([
      confirmTransactionCompletion(
        { db, redis, clock },
        { transactionPublicId: tx1Base.publicId, claimPublicId: claim4Id, actorAccountId: buyerOwner.accountId }
      ),
      confirmTransactionCompletion(
        { db, redis, clock },
        { transactionPublicId: tx1Base.publicId, claimPublicId: claim4Id, actorAccountId: buyerTm.accountId }
      ),
    ]);
    expect(dualConfirm.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(dualConfirm.filter((r) => r.status === "rejected")).toHaveLength(1);
    const doneDetail = await getTradeTransactionDetail(db, tx1Base.publicId, sellerOwner.accountId);
    expect(doneDetail.status).toBe("Completed");
    // 终态不可退回或取消
    await expect(
      cancelTradeTransaction(
        { db, redis, clock },
        { transactionPublicId: tx1Base.publicId, actorAccountId: buyerOwner.accountId, reason: "反悔" }
      )
    ).rejects.toMatchObject({ code: "INVALID_TRANSACTION_STATUS", status: 409 });

    // 5. 新开第 2 笔交易测 InProgress 单方必填原因取消 -> Cancelled
    const buyerInd = await createVerifiedUser(db, pool, redis, clock, "t13_buyer_ind", 0);
    const intent2 = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: buyerInd.accountId }
    );
    const { transaction: tx2Base } = await acceptTradeIntent(
      { db, redis, clock },
      { intentPublicId: intent2.publicId, actorAccountId: sellerOwner.accountId }
    );

    const cancelled2 = await cancelTradeTransaction(
      { db, redis, clock },
      {
        transactionPublicId: tx2Base.publicId,
        actorAccountId: buyerInd.accountId,
        reason: "双方线上时间不合，买方主动终止记录",
      }
    );
    expect(cancelled2.status).toBe("Cancelled");
    expect(cancelled2.cancelledByRoleLabel).toBe("已由买方终止记录");

    // 6. 派发 Outbox 验证邮件 #34–#39 全部渲染投递且无报错
    const mailBefore = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, clock);
    const sentSubjects = mailAdapter.sentMessages.slice(mailBefore).map((m) => m.subject);
    expect(sentSubjects.some((s) => s.includes("收到完成确认声明"))).toBe(true);
    expect(sentSubjects.some((s) => s.includes("完成声明已撤回"))).toBe(true);
    expect(sentSubjects.some((s) => s.includes("退回继续交易"))).toBe(true);
    expect(sentSubjects.some((s) => s.includes("完成确认超时"))).toBe(true);
    expect(sentSubjects.some((s) => s.includes("完成"))).toBe(true);
    expect(sentSubjects.some((s) => s.includes("已被买方终止记录"))).toBe(true);

    // 7. 验证 trade_transaction_events 不可篡改触发器与数据库记录
    await expect(
      pool.query("UPDATE trade_transaction_events SET reason = 'tamper'")
    ).rejects.toThrow(/append-only/i);
    await expect(pool.query("DELETE FROM trade_transaction_events")).rejects.toThrow(/append-only/i);

    const rawTx2 = await db
      .select()
      .from(tradeTransactions)
      .where(eq(tradeTransactions.publicId, tx2Base.publicId));
    expect(rawTx2[0]!.cancelledByAccountId).toBe(buyerInd.accountId);
  });
});
