import crypto from "node:crypto";
import path from "node:path";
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
  claimTransactionCompletion,
  confirmTransactionCompletion,
  createTradeIntent,
  getMerchantReputationPublicSummary,
  getTransactionReviewsForParticipant,
  listMerchantPublicReviews,
  replyToTradeReview,
  submitTradeReview,
  TRADE_REVIEW_DISCLAIMER,
  TRADE_REVIEW_PUBLISH_JOB_NAME,
} from "@/modules/marketplace";
import {
  acceptMerchantMemberInvite,
  adminReviewMerchantApplication,
  createMerchantDraft,
  inviteMerchantMember,
  submitMerchantApplication,
} from "@/modules/merchant";
import { listModerationLogs, moderateHideTradeReview } from "@/modules/moderation";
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

describe("V2-T16 Completed 交易双盲评价、过窗自动公开 Worker 与短期防刷 Merchant Reputation 集成测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const createdRedises: ReturnType<typeof createRedisClient>[] = [];
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t16_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    const redis = createRedisClient(redisUrl, { keyPrefix: `${dbName}:` });
    createdRedises.push(redis);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    const clock = new FakeClock(new Date("2026-07-01T00:00:00.000Z"));
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "t16-setup",
        reason: "V2-T16 allowlist",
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
        notes: "V2-T16 JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "t16-tab", name: "T16频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t16-tab", slug: "t16-trade", name: "T16交易", isTradeEnabled: true, sortOrder: 1 },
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
    role: "member" | "moderator" | "admin" = "member",
    trustLevel = 1
  ) {
    const email = `${username}@example.com`;
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter, clock },
      {
        email,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        remoteIp: `10.16.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
      }
    );
    const token = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await verifyEmailWithToken({ db, redis, clock }, { token });
    await pool.query(
      "UPDATE accounts SET residence_country_code = 'JP', role = $1, trust_level = $2 WHERE public_id = $3",
      [role, trustLevel, reg.user.publicId]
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
        displayName: `T16商家-${slug}`,
        slug,
        registrationCountryCode: "JP",
        operatingCountryCode: "JP",
        legalName: `T16 KK ${slug}`,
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
        notes: "V2-T16 核验通过",
      }
    );
    return m;
  }

  async function drainOutbox(
    db: ReturnType<typeof createDatabase>,
    redis: ReturnType<typeof createRedisClient>,
    clock: FakeClock
  ) {
    for (let round = 0; round < 5; round += 1) {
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

  it("验证非 Completed 禁评、盲态绝对隔离、双方同步公开、过窗 Worker、防刷降权、单次回复与治理隐藏重算", async () => {
    const { pool, db, redis, clock } = await createScratchDb("core");
    const admin = await createVerifiedUser(db, pool, redis, clock, "t16admin", "admin", 4);
    const mod = await createVerifiedUser(db, pool, redis, clock, "t16mod", "moderator", 4);
    const sellerOwner = await createVerifiedUser(db, pool, redis, clock, "t16sown", "member", 0);
    const sellerMgr = await createVerifiedUser(db, pool, redis, clock, "t16smgr", "member", 0);
    const sellerEdt = await createVerifiedUser(db, pool, redis, clock, "t16sedt", "member", 0);
    const buyerA = await createVerifiedUser(db, pool, redis, clock, "t16buya", "member", 0);
    const buyerB = await createVerifiedUser(db, pool, redis, clock, "t16buyb", "member", 0);

    const biz = await createVerifiedBiz(
      db,
      redis,
      clock,
      admin.accountId,
      sellerOwner.accountId,
      "t16-biz"
    );

    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerOwner.accountId,
        actorUsername: sellerOwner.username,
        invitedEmail: sellerMgr.email,
        role: "trade_manager",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerMgr.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );
    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerOwner.accountId,
        actorUsername: sellerOwner.username,
        invitedEmail: sellerEdt.email,
        role: "editor",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerEdt.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );

    const topic = await createTopic(
      { db, redis, clock },
      {
        authorAccountId: sellerOwner.accountId,
        authorTrustLevel: 0,
        partyType: "merchant",
        merchantPublicId: biz.publicId,
        nodeSlug: "t16-trade",
        title: "T16 企业服务双盲评价标的",
        bodyMarkdown: "正规可验证服务",
        trade: { tradeKind: "service", priceAmount: "199", currency: "USD" },
      }
    );

    async function completeTx(buyerId: number, confirmBySellerId: number) {
      const intent = await createTradeIntent(
        { db, redis, clock, appUrl: "http://localhost:3000" },
        { topicPublicId: topic.publicId, actorAccountId: buyerId }
      );
      const acc = await acceptTradeIntent(
        { db, redis, clock, appUrl: "http://localhost:3000" },
        {
          intentPublicId: intent.publicId,
          actorAccountId: confirmBySellerId,
          confirmMultiTransaction: true,
        }
      );
      const txId = acc.transaction.publicId;
      const cl = await claimTransactionCompletion(
        { db, clock, appUrl: "http://localhost:3000" },
        { transactionPublicId: txId, actorAccountId: confirmBySellerId }
      );
      await confirmTransactionCompletion(
        { db, clock, appUrl: "http://localhost:3000" },
        {
          transactionPublicId: txId,
          claimPublicId: cl.activePendingClaim!.publicId,
          actorAccountId: buyerId,
        }
      );
      return txId;
    }

    // 0. 非 Completed 状态严禁评价
    const pendingIntent = await createTradeIntent(
      { db, redis, clock, appUrl: "http://localhost:3000" },
      { topicPublicId: topic.publicId, actorAccountId: buyerB.accountId }
    );
    const inProgAcc = await acceptTradeIntent(
      { db, redis, clock, appUrl: "http://localhost:3000" },
      { intentPublicId: pendingIntent.publicId, actorAccountId: sellerOwner.accountId }
    );
    await expect(
      submitTradeReview(
        { db, clock, appUrl: "http://localhost:3000" },
        {
          transactionPublicId: inProgAcc.transaction.publicId,
          actorAccountId: buyerB.accountId,
          sentiment: "positive",
          comment: "未完成交易禁评",
        }
      )
    ).rejects.toMatchObject({ status: 409, code: "REVIEW_REQUIRES_COMPLETED_TRANSACTION" });

    // 1. 完成 tx1（BuyerA <-> Biz），验证 Editor 越权拦截
    const tx1 = await completeTx(buyerA.accountId, sellerOwner.accountId);
    await expect(
      submitTradeReview(
        { db, clock, appUrl: "http://localhost:3000" },
        {
          transactionPublicId: tx1,
          actorAccountId: sellerEdt.accountId,
          sentiment: "positive",
          comment: "Editor 不得越权提交评价",
        }
      )
    ).rejects.toMatchObject({ status: 403 });

    // BuyerA 先评（负面评价，检验后续刷单无法轻松洗白）
    const p1 = await submitTradeReview(
      { db, clock, appUrl: "http://localhost:3000" },
      {
        transactionPublicId: tx1,
        actorAccountId: buyerA.accountId,
        sentiment: "negative",
        comment: "首单履约响应明显延迟，记一次真实差评",
      }
    );
    expect(p1.myReview?.visibilityStatus).toBe("blind_pending");
    expect(p1.myReview?.weightFactor).toBe("1.00");
    expect(p1.counterpartyReview).toBeNull();

    // 双盲期内商家侧看不见对方任何评价内容与倾向，公开声誉统计仍为 0！
    const sellerBlindView = await getTransactionReviewsForParticipant(
      { db, clock },
      tx1,
      sellerMgr.accountId
    );
    expect(sellerBlindView.counterpartyBlindPending).toBe(true);
    expect(sellerBlindView.counterpartyReview).toBeNull();
    expect((await getMerchantReputationPublicSummary(db, biz.id)).totalPublishedCount).toBe(0);
    expect(await listMerchantPublicReviews(db, biz.id, 10)).toHaveLength(0);

    // BuyerA 不得重复提交，也不得在数据库物理删除
    await expect(
      submitTradeReview(
        { db, clock, appUrl: "http://localhost:3000" },
        {
          transactionPublicId: tx1,
          actorAccountId: buyerA.accountId,
          sentiment: "positive",
          comment: "试图覆盖",
        }
      )
    ).rejects.toMatchObject({ status: 409, code: "REVIEW_ALREADY_SUBMITTED" });
    await expect(
      pool.query(`DELETE FROM trade_reviews WHERE public_id = $1`, [p1.myReview!.publicId])
    ).rejects.toThrow(/cannot be physically deleted/i);

    // 卖方 Trade Manager 提交评价 -> 双盲同步公开（双方均变为 published）
    const p2 = await submitTradeReview(
      { db, clock, appUrl: "http://localhost:3000" },
      {
        transactionPublicId: tx1,
        actorAccountId: sellerMgr.accountId,
        sentiment: "positive",
        comment: "买方确认干脆",
      }
    );
    expect(p2.myReview?.visibilityStatus).toBe("published");
    expect(p2.counterpartyReview?.visibilityStatus).toBe("published");
    expect(p2.counterpartyReview?.sentiment).toBe("negative");
    expect(p2.counterpartyReview?.canReply).toBe(true);

    // 商家只允许追加 1 次回复
    const buyerReviewPublicId = p2.counterpartyReview!.publicId;
    const replyRes = await replyToTradeReview(
      { db, clock, appUrl: "http://localhost:3000" },
      {
        reviewPublicId: buyerReviewPublicId,
        actorAccountId: sellerOwner.accountId,
        replyBody: "已收到反馈，我方已优化客服排班。",
      }
    );
    expect(replyRes.replyBody).toBe("已收到反馈，我方已优化客服排班。");
    expect(replyRes.canReply).toBe(false);
    await expect(
      replyToTradeReview(
        { db, clock, appUrl: "http://localhost:3000" },
        {
          reviewPublicId: buyerReviewPublicId,
          actorAccountId: sellerMgr.accountId,
          replyBody: "试图发第二次回复",
        }
      )
    ).rejects.toMatchObject({ status: 409, code: "REVIEW_REPLY_ALREADY_EXISTS" });

    // 2. 同对 Trade Party（BuyerB <-> Biz）在短期内连续成交 2 单并均刷好评，验证第 2 单降权至 0.25（即使另一方未提交，待 Worker 公开后验证）
    const tx2 = await completeTx(buyerB.accountId, sellerOwner.accountId);
    await submitTradeReview(
      { db, clock, appUrl: "http://localhost:3000" },
      { transactionPublicId: tx2, actorAccountId: buyerB.accountId, sentiment: "positive", comment: "BuyerB 第 1 单好评" }
    );
    await submitTradeReview(
      { db, clock, appUrl: "http://localhost:3000" },
      { transactionPublicId: tx2, actorAccountId: sellerMgr.accountId, sentiment: "positive", comment: "回评1" }
    );

    const tx3 = await completeTx(buyerB.accountId, sellerMgr.accountId);
    const p3 = await submitTradeReview(
      { db, clock, appUrl: "http://localhost:3000" },
      { transactionPublicId: tx3, actorAccountId: buyerB.accountId, sentiment: "positive", comment: "BuyerB 短期第 2 单好评降权验证" }
    );
    expect(p3.myReview?.weightFactor).toBe("0.25");
    expect(p3.myReview?.visibilityStatus).toBe("blind_pending");

    // 3. 此时 tx3 是单方评价 blind_pending（未双提交，也未过 14 天），公众不可见
    const summaryBeforeWorker = await getMerchantReputationPublicSummary(db, biz.id);
    expect(summaryBeforeWorker.totalPublishedCount).toBe(2); // tx1 (negative 1.00) + tx2 (positive 1.00)
    expect(summaryBeforeWorker.positiveRatePercent).toBe("50.00");

    // 推进时钟 +15 天（超出 14 天盲期），经 Worker 执行幂等过窗公开
    const postWindowClock = new FakeClock(new Date(clock.now().getTime() + 15 * 24 * 60 * 60 * 1000));
    const workerFirst = (await executeWorkerJobPayload(
      db,
      TRADE_REVIEW_PUBLISH_JOB_NAME,
      {},
      { redis, mailAdapter, clock: postWindowClock, appUrl: "http://localhost:3000" }
    )) as { scannedCount: number; publishedCount: number };
    expect(workerFirst.publishedCount).toBe(1);

    // 幂等复跑应返回 0
    const workerSecond = (await executeWorkerJobPayload(
      db,
      TRADE_REVIEW_PUBLISH_JOB_NAME,
      {},
      { redis, mailAdapter, clock: postWindowClock, appUrl: "http://localhost:3000" }
    )) as { scannedCount: number; publishedCount: number };
    expect(workerSecond.publishedCount).toBe(0);

    // 校验防刷权重聚合生效：tx1(-1.00) + tx2(+1.00) + tx3(+0.25) -> 加权好评率 1.25 / 2.25 = 55.56%（非未降权的 66.67%）
    const summaryAfterWorker = await getMerchantReputationPublicSummary(db, biz.id);
    expect(summaryAfterWorker.totalPublishedCount).toBe(3);
    expect(summaryAfterWorker.weightedPositiveScore).toBe("1.25");
    expect(summaryAfterWorker.weightedTotalScore).toBe("2.25");
    expect(summaryAfterWorker.positiveRatePercent).toBe("55.56");
    expect(summaryAfterWorker.disclaimerText).toBe(TRADE_REVIEW_DISCLAIMER);

    // 4. 治理隐藏 tx3 刷单评价后，立即可见剔除并重算 Merchant Reputation + 写入不可篡改日志
    await moderateHideTradeReview(
      db,
      { accountId: mod.accountId, role: "moderator" },
      {
        reviewPublicId: p3.myReview!.publicId,
        reason: "核实为短期重复刷信誉评价，予以隐藏处理",
        now: postWindowClock.now(),
      }
    );
    const summaryAfterHide = await getMerchantReputationPublicSummary(db, biz.id);
    expect(summaryAfterHide.totalPublishedCount).toBe(2);
    expect(summaryAfterHide.positiveRatePercent).toBe("50.00");

    const logs = await listModerationLogs(db, { accountId: admin.accountId, role: "admin" });
    expect(logs.some((l) => l.action === "trade_review_hide" && l.targetPublicId === p3.myReview!.publicId)).toBe(true);

    // 5. Merchant Reputation 完全独立于账号 Trust Level（sellerOwner 仍为初始 0）
    const ownerTlRow = await pool.query<{ trust_level: number }>(
      "SELECT trust_level FROM accounts WHERE id = $1",
      [sellerOwner.accountId]
    );
    expect(ownerTlRow.rows[0]?.trust_level).toBe(0);

    // 6. 验证 #43（邀请评价）与 #44（评价公开/回复通知）邮件真实投递且附带 trade_updates RFC 8058 头
    const mailBefore = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, postWindowClock);
    const delivered = mailAdapter.sentMessages.slice(mailBefore);
    const reviewInvites = delivered.filter((m) => m.subject.includes("发表评价"));
    const reviewPubs = delivered.filter((m) => m.subject.includes("新的公开评价或回复"));
    expect(reviewInvites.length).toBeGreaterThanOrEqual(1);
    expect(reviewPubs.length).toBeGreaterThanOrEqual(1);
    expect(reviewInvites[0]?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(reviewPubs[0]?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });
});
