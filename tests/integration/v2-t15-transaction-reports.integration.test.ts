import crypto from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTopic, getPublicTopicByPublicId } from "@/modules/discussion";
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
  expireInactiveTradeTransactions,
  getTradeTransactionDetail,
} from "@/modules/marketplace";
import { tradeTransactions } from "@/modules/marketplace/schema";
import {
  acceptMerchantMemberInvite,
  adminReviewMerchantApplication,
  createMerchantDraft,
  getMerchantByPublicIdOrSlug,
  inviteMerchantMember,
  submitMerchantApplication,
} from "@/modules/merchant";
import {
  createTransactionReport,
  listModerationLogs,
  listMyReports,
  moderateApplyTransactionGovernance,
  ModerationError,
  resolveReport,
  updateReportProgressForModeration,
} from "@/modules/moderation";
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

describe("V2-T15 交易全五态异常举报、内部笔记零泄露与联动社区治理集成测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const createdRedises: ReturnType<typeof createRedisClient>[] = [];
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t15_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    const redis = createRedisClient(redisUrl, { keyPrefix: `${dbName}:` });
    createdRedises.push(redis);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    const clock = new FakeClock(new Date("2026-06-22T00:00:00.000Z"));
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "t15-setup",
        reason: "V2-T15 allowlist",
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
        notes: "V2-T15 JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "t15-tab", name: "T15频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t15-tab", slug: "t15-trade", name: "T15交易", isTradeEnabled: true, sortOrder: 1 },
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
    trustLevel = 3
  ) {
    const email = `${username}@example.com`;
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter, clock },
      {
        email,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        remoteIp: `10.15.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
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
        displayName: `T15企业商家-${slug}`,
        slug,
        registrationCountryCode: "JP",
        operatingCountryCode: "JP",
        legalName: `T15 KK ${slug}`,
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
        notes: "V2-T15 核验通过",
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

  it("覆盖全部五种交易状态举报、排除 Editor/外部人员、零泄露内部 resolutionNote、与不改交易态/不重开 Completed 的联动治理", async () => {
    const { pool, db, redis, clock } = await createScratchDb("main");
    const admin = await createVerifiedUser(db, pool, redis, clock, "t15admin", "admin", 4);
    const mod = await createVerifiedUser(db, pool, redis, clock, "t15mod", "moderator", 4);
    const sellerOwner = await createVerifiedUser(db, pool, redis, clock, "t15sellown", "member", 3);
    const sellerManager = await createVerifiedUser(db, pool, redis, clock, "t15sellmgr", "member", 2);
    const sellerEditor = await createVerifiedUser(db, pool, redis, clock, "t15selledt", "member", 2);
    const buyer = await createVerifiedUser(db, pool, redis, clock, "t15buyer", "member", 2);
    const outsider = await createVerifiedUser(db, pool, redis, clock, "t15out", "member", 3);

    const merchant = await createVerifiedBiz(
      db,
      redis,
      clock,
      admin.accountId,
      sellerOwner.accountId,
      "t15-biz"
    );

    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: merchant.publicId,
        actorAccountId: sellerOwner.accountId,
        actorUsername: sellerOwner.username,
        invitedEmail: sellerManager.email,
        role: "trade_manager",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: merchant.publicId,
        actorAccountId: sellerManager.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );

    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: merchant.publicId,
        actorAccountId: sellerOwner.accountId,
        actorUsername: sellerOwner.username,
        invitedEmail: sellerEditor.email,
        role: "editor",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: merchant.publicId,
        actorAccountId: sellerEditor.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );

    const topic = await createTopic(
      { db, redis, clock },
      {
        authorAccountId: sellerOwner.accountId,
        authorTrustLevel: 3,
        partyType: "merchant",
        merchantPublicId: merchant.publicId,
        nodeSlug: "t15-trade",
        title: "T15 高频交易测试商品",
        bodyMarkdown: "正规商品测试",
        trade: {
          tradeKind: "sell",
          priceAmount: "299.00",
          currency: "CNY",
          isNegotiable: false,
        },
      }
    );

    async function spawnInProgressTx() {
      const intent = await createTradeIntent(
        { db, redis, clock, appUrl: "http://localhost:3000" },
        {
          topicPublicId: topic.publicId,
          actorAccountId: buyer.accountId,
          note: "下单测试",
        }
      );
      const accepted = await acceptTradeIntent(
        { db, redis, clock, appUrl: "http://localhost:3000" },
        {
          intentPublicId: intent.publicId,
          actorAccountId: sellerManager.accountId,
          confirmMultiTransaction: true,
        }
      );
      return accepted.transaction.publicId;
    }

    // 分别构造 5 种交易状态：先构造会进入长期过期的单，过期后再生成其余未过期单
    const txExpired = await spawnInProgressTx();
    const futureClock = new FakeClock(new Date(clock.now().getTime() + 40 * 24 * 3600 * 1000));
    await expireInactiveTradeTransactions(
      { db, clock: futureClock, inactivityExpireDays: 30 },
      { batchSize: 50 }
    );

    const txInProgress = await spawnInProgressTx();

    const txCompPending = await spawnInProgressTx();
    await claimTransactionCompletion(
      { db, clock, appUrl: "http://localhost:3000" },
      { transactionPublicId: txCompPending, actorAccountId: sellerManager.accountId, note: "交付完成" }
    );

    const txCompleted = await spawnInProgressTx();
    const claimRes = await claimTransactionCompletion(
      { db, clock, appUrl: "http://localhost:3000" },
      { transactionPublicId: txCompleted, actorAccountId: sellerManager.accountId, note: "等待确认" }
    );
    await confirmTransactionCompletion(
      { db, clock, appUrl: "http://localhost:3000" },
      {
        transactionPublicId: txCompleted,
        claimPublicId: claimRes.activePendingClaim!.publicId,
        actorAccountId: buyer.accountId,
      }
    );

    const txCancelled = await spawnInProgressTx();
    await cancelTradeTransaction(
      { db, clock, appUrl: "http://localhost:3000" },
      { transactionPublicId: txCancelled, actorAccountId: buyer.accountId, reason: "协商取消记录" }
    );

    const fiveTxs = [
      { id: txInProgress, status: "InProgress" },
      { id: txCompPending, status: "CompletionPending" },
      { id: txCompleted, status: "Completed" },
      { id: txCancelled, status: "Cancelled" },
      { id: txExpired, status: "Expired" },
    ] as const;

    // 1. 权限守卫：外部成员 outsider 与商家 Editor 均被拒绝 403
    await expect(
      createTransactionReport(db, {
        reporterAccountId: outsider.accountId,
        transactionPublicId: txInProgress,
        category: "fraud",
        reason: "外部路人恶意举报测试",
        now: clock.now(),
      })
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      createTransactionReport(db, {
        reporterAccountId: sellerEditor.accountId,
        transactionPublicId: txInProgress,
        category: "harassment",
        reason: "Editor 不具备交易参与权限",
        now: clock.now(),
      })
    ).rejects.toMatchObject({ status: 403 });

    // 2. 五态全允许买方或卖方 Trade Manager 发起结构化举报，且交易主状态纹丝不动
    const reportIds: string[] = [];
    for (const item of fiveTxs) {
      const detailBefore = await getTradeTransactionDetail(db, item.id, buyer.accountId);
      expect(detailBefore.status).toBe(item.status);

      const created = await createTransactionReport(db, {
        reporterAccountId: buyer.accountId,
        transactionPublicId: item.id,
        category: "false_info",
        reason: `验证 ${item.status} 状态交易可被参与方合法举报`,
        now: clock.now(),
      });
      expect(created.status).toBe("pending");
      expect(created.reporterVisibleStatus).toBe("submitted");
      expect(created.transactionStatus).toBe(item.status);
      reportIds.push(created.publicId);

      const detailAfter = await getTradeTransactionDetail(db, item.id, buyer.accountId);
      expect(detailAfter.status).toBe(item.status);
    }

    const mgrReport = await createTransactionReport(db, {
      reporterAccountId: sellerManager.accountId,
      transactionPublicId: txCompleted,
      category: "harassment",
      reason: "买家在交易完成后恶意电话骚扰，请核查治理",
      now: clock.now(),
    });
    expect(mgrReport.transactionStatus).toBe("Completed");

    // 3. 完整推进状态机：under_review (#47) -> needs_info (#46) -> resolved (#48)，严禁泄露 internalNote
    const completedReportId = reportIds[2]!;
    const secretInternalNote = "INTERNAL_CONFIDENTIAL_STAFF_REASON_DO_NOT_LEAK_7788";
    const publicSafeSummary = "平台已依据社区规则对相关账号与商家完成核查评估（不裁定现实合同）。";

    await updateReportProgressForModeration(
      db,
      { accountId: mod.accountId, role: "moderator" },
      {
        reportPublicId: completedReportId,
        action: "under_review",
        internalNote: secretInternalNote,
        now: clock.now(),
      }
    );

    await updateReportProgressForModeration(
      db,
      { accountId: mod.accountId, role: "moderator" },
      {
        reportPublicId: completedReportId,
        action: "needs_info",
        publicPromptOrSummary: "请在我的举报说明内补充发生异常的公开主题时间线说明（切勿发送证件原件）。",
        internalNote: secretInternalNote,
        now: new Date(clock.now().getTime() + 1000),
      }
    );

    await resolveReport(
      db,
      { accountId: mod.accountId, role: "moderator" },
      {
        reportPublicId: completedReportId,
        resolutionStatus: "resolved",
        note: secretInternalNote,
        publicSummary: publicSafeSummary,
        now: new Date(clock.now().getTime() + 2000),
      }
    );

    const buyerMyReports = await listMyReports(db, buyer.accountId);
    const targetMyReport = buyerMyReports.find((r) => r.publicId === completedReportId);
    expect(targetMyReport).toBeDefined();
    expect(targetMyReport?.status).toBe("resolved");
    expect(targetMyReport?.reporterVisibleStatus).toBe("resolved_action_taken");
    expect(targetMyReport?.publicSummary).toBe(publicSafeSummary);
    expect("resolutionNote" in (targetMyReport as unknown as Record<string, unknown>)).toBe(false);
    expect(JSON.stringify(buyerMyReports)).not.toContain(secretInternalNote);

    // 4. 联动社区治理动作：Topic Disputed、账号禁言、商家 Suspended，并验证 Completed 交易绝不被修改或重开！
    const govTopicRes = await moderateApplyTransactionGovernance(
      db,
      { accountId: mod.accountId, role: "moderator" },
      {
        transactionPublicId: txCompleted,
        action: "freeze_topic_dispute",
        reason: "接交易异常举报，对公开主题加注风险警示",
        redis,
        now: new Date(clock.now().getTime() + 3000),
      }
    );
    expect(govTopicRes.transactionStatusPreserved).toBe("Completed");
    const topicView = await getPublicTopicByPublicId(db, topic.publicId);
    expect(topicView?.trade?.tradeStatus).toBe("Disputed");

    await moderateApplyTransactionGovernance(
      db,
      { accountId: mod.accountId, role: "moderator" },
      {
        transactionPublicId: txCompleted,
        action: "mute_party_account",
        targetAccountPublicId: buyer.publicId,
        durationHours: 12,
        reason: "核查确认存在骚扰言行，禁言 12 小时",
        redis,
        now: new Date(clock.now().getTime() + 4000),
      }
    );

    await moderateApplyTransactionGovernance(
      db,
      { accountId: admin.accountId, role: "admin" },
      {
        transactionPublicId: txCompleted,
        action: "suspend_merchant",
        reason: "商家主体风控核查异常，暂停经营资格",
        redis,
        now: new Date(clock.now().getTime() + 5000),
      }
    );

    const updatedMerchant = await getMerchantByPublicIdOrSlug(db, merchant.publicId);
    expect(updatedMerchant.operatingStatus).toBe("suspended");

    const dbTxRow = await db
      .select()
      .from(tradeTransactions)
      .where(eq(tradeTransactions.publicId, txCompleted))
      .limit(1);
    expect(dbTxRow[0]?.status).toBe("Completed");

    // 5. 运行真实 Worker 投递并检验 #45–#49 邮件且确保内部笔记绝未泄入任何邮件
    const mailStartIdx = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, new FakeClock(new Date(clock.now().getTime() + 60_000)));
    const renderedMails = mailAdapter.sentMessages.slice(mailStartIdx);
    const subjects = renderedMails.map((m) => m.subject).join("\n");
    const allTexts = renderedMails.map((m) => `${m.subject}\n${m.text}\n${m.html}`).join("\n");

    expect(subjects).toContain("已受理"); // #45
    expect(subjects).toContain("状态更新"); // #47
    expect(subjects).toContain("需要补充说明信息"); // #46
    expect(subjects).toContain("已处理完成"); // #48
    expect(subjects).toContain("[治理通知]"); // #49
    expect(allTexts).not.toContain(secretInternalNote);

    const logs = await listModerationLogs(db, { accountId: admin.accountId, role: "admin" }, { limit: 20 });
    expect(logs.some((l) => l.action === "trade_transaction_governance_freeze_topic")).toBe(true);
    expect(logs.some((l) => l.action === "merchant_suspend_from_transaction_report")).toBe(true);
    expect(ModerationError).toBeDefined();
  });
});
