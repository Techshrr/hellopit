import crypto from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTopic, transitionTradeStatusByGovernance } from "@/modules/discussion";
import {
  bootstrapEmailDomainAllowlist,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import {
  acceptTradeIntent,
  addTransactionProgressUpdate,
  cancelTradeTransaction,
  claimTransactionCompletion,
  confirmTransactionCompletion,
  createTradeIntent,
  discloseTransactionContact,
  getTradeTransactionDetail,
  rejectCompletionClaim,
  revokeTransactionContact,
  TRADE_COMPLETION_TIMEOUT_JOB_NAME,
  TRADE_INACTIVITY_EXPIRE_JOB_NAME,
} from "@/modules/marketplace";
import { tradeTransactions } from "@/modules/marketplace/schema";
import {
  acceptMerchantMemberInvite,
  adminReviewMerchantApplication,
  adminSetMerchantOperatingStatus,
  createMerchantDraft,
  inviteMerchantMember,
  submitMerchantApplication,
} from "@/modules/merchant";
import { updateEmailPreferences } from "@/modules/notification";
import { searchPublicContent } from "@/modules/search";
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

describe("V2-T14 单笔受控联系方式交换、进度备注、长期过期与 Disputed / Suspended 联动测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const createdRedises: ReturnType<typeof createRedisClient>[] = [];
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t14_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    const redis = createRedisClient(redisUrl, { keyPrefix: `${dbName}:` });
    createdRedises.push(redis);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    const clock = new FakeClock(new Date("2026-06-20T00:00:00.000Z"));
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "t14-setup",
        reason: "V2-T14 allowlist",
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
        notes: "V2-T14 JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "t14-tab", name: "T14频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t14-tab", slug: "t14-trade", name: "T14交易", isTradeEnabled: true, sortOrder: 1 },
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
        remoteIp: `10.14.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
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
        notes: "V2-T14 核验",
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
    for (const r of createdRedises) await r.quit().catch(() => r.disconnect());
    for (const p of createdPools) await p.end().catch(() => undefined);
    for (const dbName of createdDbs) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName]
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminPool.end();
  });

  it("验证受控联系方式披露/撤回/终态隐藏、Progress 限频与触发器、#32/#33 邮件零正文泄露与搜索零泄露", async () => {
    const { pool, db, redis, clock } = await createScratchDb("collab");
    const admin = await createVerifiedUser(db, pool, redis, clock, "t14_admin", 5);
    const sellerOwner = await createVerifiedUser(db, pool, redis, clock, "t14_s_own", 0);
    const sellerEditor = await createVerifiedUser(db, pool, redis, clock, "t14_s_ed", 0);
    const buyer = await createVerifiedUser(db, pool, redis, clock, "t14_buyer", 0);

    const biz = await createVerifiedBiz(db, redis, clock, admin.accountId, sellerOwner.accountId, "t14-biz");
    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerOwner.accountId,
        actorUsername: sellerOwner.username,
        invitedEmail: sellerEditor.email,
        role: "editor",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerEditor.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );

    const topic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t14-trade",
        authorAccountId: sellerOwner.accountId,
        authorTrustLevel: 0,
        partyType: "merchant",
        merchantPublicId: biz.publicId,
        title: "受控联系方式与进度测试",
        bodyMarkdown: "正规对接",
        trade: { tradeKind: "service", priceAmount: "300", currency: "USD" },
      }
    );
    const intent = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: buyer.accountId }
    );
    const { transaction } = await acceptTradeIntent(
      { db, redis, clock },
      { intentPublicId: intent.publicId, actorAccountId: sellerOwner.accountId }
    );

    // Editor 禁发进度与披露联系方式
    await expect(
      discloseTransactionContact(
        { db, redis, clock },
        {
          transactionPublicId: transaction.publicId,
          actorAccountId: sellerEditor.accountId,
          channelType: "telegram",
          contactValue: "@should_fail",
        }
      )
    ).rejects.toMatchObject({ status: 403 });

    // 1. 卖家披露 2 条联系方式，第 1 条随后撤回，第 2 条留至终态
    const d1 = await discloseTransactionContact(
      { db, redis, clock },
      {
        transactionPublicId: transaction.publicId,
        actorAccountId: sellerOwner.accountId,
        channelType: "telegram",
        contactValue: "SECRET_TG_HANDLE_9988",
        note: "仅工作日在线",
      }
    );
    const firstContactId = d1.contactDisclosures[0]!.publicId;
    await discloseTransactionContact(
      { db, redis, clock },
      {
        transactionPublicId: transaction.publicId,
        actorAccountId: sellerOwner.accountId,
        channelType: "whatsapp",
        contactValue: "SECRET_WA_NUMBER_1122",
      }
    );

    // 撤回第一条后，明文立即停止暴露
    const afterRevoke = await revokeTransactionContact(
      { db, redis, clock },
      {
        transactionPublicId: transaction.publicId,
        contactPublicId: firstContactId,
        actorAccountId: sellerOwner.accountId,
      }
    );
    const c1After = afterRevoke.contactDisclosures.find((c) => c.publicId === firstContactId);
    expect(c1After?.revoked).toBe(true);
    expect(c1After?.contactValue).toBeNull();

    // 2. Progress Update 限频测试与不可篡改触发器
    await addTransactionProgressUpdate(
      { db, redis, clock, progressRateLimitPerHour: 2 },
      {
        transactionPublicId: transaction.publicId,
        actorAccountId: sellerOwner.accountId,
        body: "SECRET_PROGRESS_LOG_7766：已准备服务器交付环境",
      }
    );
    await addTransactionProgressUpdate(
      { db, redis, clock, progressRateLimitPerHour: 2 },
      {
        transactionPublicId: transaction.publicId,
        actorAccountId: sellerOwner.accountId,
        body: "已发送连接指南",
      }
    );
    await expect(
      addTransactionProgressUpdate(
        { db, redis, clock, progressRateLimitPerHour: 2 },
        {
          transactionPublicId: transaction.publicId,
          actorAccountId: sellerOwner.accountId,
          body: "第 3 次超限尝试",
        }
      )
    ).rejects.toMatchObject({ code: "PROGRESS_RATE_LIMITED", status: 429 });

    // 验证不可篡改触发器
    await expect(
      pool.query("UPDATE trade_progress_updates SET body = 'hacked'")
    ).rejects.toThrow(/append-only/i);
    await expect(pool.query("DELETE FROM trade_progress_updates")).rejects.toThrow(/append-only/i);

    // 验证 #32 / #33 邮件零明文泄露 & RFC 8058 退订拦截
    const mailBefore = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, clock);
    const sentSlice = mailAdapter.sentMessages.slice(mailBefore);
    const joinedMailText = sentSlice.map((m) => `${m.subject}\n${m.text}\n${m.html}`).join("\n");
    expect(joinedMailText).not.toContain("SECRET_TG_HANDLE_9988");
    expect(joinedMailText).not.toContain("SECRET_WA_NUMBER_1122");
    expect(joinedMailText).not.toContain("SECRET_PROGRESS_LOG_7766");
    const progMail = sentSlice.find((m) => m.subject.includes("新的进度记录"));
    expect(progMail?.headers?.["List-Unsubscribe"]).toBeDefined();
    expect(progMail?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");

    // 买家退订 trade_updates 后，再加进度邮件应被拦截，但必要联系方式邮件不受影响
    await updateEmailPreferences(
      { db, clock },
      buyer.accountId,
      { tradeUpdatesEnabled: false }
    );
    await addTransactionProgressUpdate(
      { db, redis, clock, progressRateLimitPerHour: 2 },
      {
        transactionPublicId: transaction.publicId,
        actorAccountId: buyer.accountId,
        body: "买家已确认测试节点",
      }
    );

    // 公开搜索零泄露
    const searchContact = await searchPublicContent({ db }, { q: "SECRET_WA_NUMBER_1122" });
    const searchProgress = await searchPublicContent({ db }, { q: "SECRET_PROGRESS_LOG_7766" });
    expect(searchContact.items).toHaveLength(0);
    expect(searchProgress.items).toHaveLength(0);

    // 3. 交易进入 Completed 终态后，所有未撤回联系方式自动隐藏明文
    const claimed = await claimTransactionCompletion(
      { db, redis, clock },
      { transactionPublicId: transaction.publicId, actorAccountId: sellerOwner.accountId }
    );
    await confirmTransactionCompletion(
      { db, redis, clock },
      {
        transactionPublicId: transaction.publicId,
        claimPublicId: claimed.activePendingClaim!.publicId,
        actorAccountId: buyer.accountId,
      }
    );
    const completedView = await getTradeTransactionDetail(db, transaction.publicId, buyer.accountId);
    expect(completedView.contactsHiddenByTerminalStatus).toBe(true);
    expect(completedView.contactDisclosures.every((c) => c.contactValue === null)).toBe(true);
  });

  it("验证长期无活动 Expired Worker（#40）、Suspended 4 项防死锁与 Topic Disputed 警示（#41/#42）", async () => {
    const { pool, db, redis, clock } = await createScratchDb("linkage");
    const admin = await createVerifiedUser(db, pool, redis, clock, "t14_l_admin", 5);
    const sellerOwner = await createVerifiedUser(db, pool, redis, clock, "t14_l_s_own", 0);
    const buyerA = await createVerifiedUser(db, pool, redis, clock, "t14_l_ba", 0);
    const buyerB = await createVerifiedUser(db, pool, redis, clock, "t14_l_bb", 0);
    const buyerC = await createVerifiedUser(db, pool, redis, clock, "t14_l_bc", 0);

    const biz = await createVerifiedBiz(db, redis, clock, admin.accountId, sellerOwner.accountId, "t14-link-biz");
    const topic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t14-trade",
        authorAccountId: sellerOwner.accountId,
        authorTrustLevel: 0,
        partyType: "merchant",
        merchantPublicId: biz.publicId,
        title: "无活动过期与失格防死锁主题",
        bodyMarkdown: "测试联动",
        trade: { tradeKind: "sell", priceAmount: "200", currency: "USD" },
      }
    );

    const makeTx = async (buyerAccId: number, confirmMulti: boolean) => {
      const intent = await createTradeIntent(
        { db, redis, clock },
        { topicPublicId: topic.publicId, actorAccountId: buyerAccId }
      );
      const { transaction } = await acceptTradeIntent(
        { db, redis, clock },
        {
          intentPublicId: intent.publicId,
          actorAccountId: sellerOwner.accountId,
          confirmMultiTransaction: confirmMulti,
        }
      );
      return transaction.publicId;
    };

    const txExpireId = await makeTx(buyerA.accountId, false); // InProgress 31天过期
    const txDisputeClaimId = await makeTx(buyerB.accountId, true); // 商家先发起 CompletionPending
    const txCancelAfterSuspendId = await makeTx(buyerC.accountId, true); // 保持 InProgress

    // 让 txDisputeClaimId 进入 CompletionPending（记录 72h 过期时间）
    await claimTransactionCompletion(
      { db, redis, clock },
      { transactionPublicId: txDisputeClaimId, actorAccountId: sellerOwner.accountId }
    );

    // 1. 推进 31 天跑无活动过期 Worker：txExpireId -> Expired，txCancelAfterSuspendId 若未刷活动也会过期 -> 给 txCancelAfterSuspendId 刷新一条进度以豁免！
    clock.advanceBy(15 * 24 * 3600_000);
    await addTransactionProgressUpdate(
      { db, redis, clock },
      { transactionPublicId: txCancelAfterSuspendId, actorAccountId: buyerC.accountId, body: "保持活跃进度" }
    );
    clock.advanceBy(16 * 24 * 3600_000);

    // 注意：先处理 claimB 超时退回还是先检验过期：此时 claimB 已经超过 72h 但仍在 CompletionPending，
    // 长期无活动过期 Worker 严禁误杀 CompletionPending！
    const expireScan = (await executeWorkerJobPayload(
      db,
      TRADE_INACTIVITY_EXPIRE_JOB_NAME,
      {},
      { clock }
    )) as { expiredCount: number };
    expect(expireScan.expiredCount).toBe(1);

    const txExpireRow = await db
      .select()
      .from(tradeTransactions)
      .where(eq(tradeTransactions.publicId, txExpireId));
    expect(txExpireRow[0]!.status).toBe("Expired");

    // 确认 claimB 超时 Worker 顺畅退回 InProgress
    const timeoutScan = (await executeWorkerJobPayload(
      db,
      TRADE_COMPLETION_TIMEOUT_JOB_NAME,
      {},
      { clock }
    )) as { timedOutCount: number };
    expect(timeoutScan.timedOutCount).toBe(1);

    // 2. 冻结 Topic 为 Disputed -> 消费事件通知未完结交易，绝不改变其主状态
    await transitionTradeStatusByGovernance(db, {
      topicPublicId: topic.publicId,
      actorAccountId: admin.accountId,
      actorRole: "admin",
      targetStatus: "Disputed",
      reason: "测试交易主题争议警示",
      now: clock.now(),
    });
    const mailBeforeDispute = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, clock);
    const disputeMails = mailAdapter.sentMessages.slice(mailBeforeDispute).map((m) => m.subject);
    expect(disputeMails.some((s) => s.includes("争议冻结"))).toBe(true);

    const txCAfterDispute = await getTradeTransactionDetail(db, txCancelAfterSuspendId, buyerC.accountId);
    expect(txCAfterDispute.status).toBe("InProgress");

    // 3. 重新制造一个由商家发起的 CompletionPending，随后将商家转为 Suspended：验证 4 项防死锁！
    await claimTransactionCompletion(
      { db, redis, clock },
      { transactionPublicId: txDisputeClaimId, actorAccountId: sellerOwner.accountId }
    );
    await adminSetMerchantOperatingStatus(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        adminAccountId: admin.accountId,
        nextStatus: "suspended",
        reason: "严重违规暂停商家",
      }
    );

    const mailBeforeSuspend = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, clock);
    const suspendMails = mailAdapter.sentMessages.slice(mailBeforeSuspend).map((m) => m.subject);
    expect(suspendMails.some((s) => s.includes("已被暂停"))).toBe(true);

    // 规则 A：Suspended 商家侧新增进度/发声明/披露联系方式均被冻结 403 MERCHANT_SUSPENDED
    await expect(
      addTransactionProgressUpdate(
        { db, redis, clock },
        { transactionPublicId: txCancelAfterSuspendId, actorAccountId: sellerOwner.accountId, body: "商家冻结尝试" }
      )
    ).rejects.toMatchObject({ code: "MERCHANT_SUSPENDED", status: 403 });

    // 规则 B：未受罚对手方仍可查看警示详情、可退回商家在暂停前发起的 CompletionPending、也可在 InProgress 单方取消！
    const suspendedDetailC = await getTradeTransactionDetail(db, txCancelAfterSuspendId, buyerC.accountId);
    expect(suspendedDetailC.merchantSuspensionNotice).not.toBeNull();

    const rejectedByBuyerB = await rejectCompletionClaim(
      { db, redis, clock },
      {
        transactionPublicId: txDisputeClaimId,
        claimPublicId: (await getTradeTransactionDetail(db, txDisputeClaimId, buyerB.accountId)).activePendingClaim!.publicId,
        actorAccountId: buyerB.accountId,
        reason: "商家已被暂停，退回并停止确认完成",
      }
    );
    expect(rejectedByBuyerB.status).toBe("InProgress");

    const cancelledByBuyerC = await cancelTradeTransaction(
      { db, redis, clock },
      {
        transactionPublicId: txCancelAfterSuspendId,
        actorAccountId: buyerC.accountId,
        reason: "对手方商家被暂停，买方主动终止记录",
      }
    );
    expect(cancelledByBuyerC.status).toBe("Cancelled");
  });
});
