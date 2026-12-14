import crypto from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTopic,
  transitionTradeStatusByAuthor,
} from "@/modules/discussion";
import {
  bootstrapEmailDomainAllowlist,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { upsertJurisdictionPolicy } from "@/modules/legal";
import {
  acceptTradeIntent,
  createTradeIntent,
  declineTradeIntent,
  listMyTradeIntents,
  TRADE_INTENT_EXPIRY_SCAN_JOB_NAME,
  withdrawTradeIntent,
} from "@/modules/marketplace";
import { tradeIntents, tradeTransactions } from "@/modules/marketplace/schema";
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

describe("V2-T12 Trade Intent 独立聚合、4 层防自买自卖、并发原子建单与联动关闭集成测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const createdRedises: ReturnType<typeof createRedisClient>[] = [];
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t12_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    const redis = createRedisClient(redisUrl, { keyPrefix: `${dbName}:` });
    createdRedises.push(redis);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    const clock = new FakeClock(new Date("2026-06-10T00:00:00.000Z"));
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "t12-setup",
        reason: "V2-T12 allowlist",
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
        notes: "V2-T12 JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "t12-tab", name: "T12频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t12-tab", slug: "t12-trade", name: "T12交易", isTradeEnabled: true, sortOrder: 1 },
      ],
    });
    return { pool, db, redis, clock };
  }

  async function createVerifiedMember(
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
        remoteIp: `10.12.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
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

  async function createVerifiedBusinessMerchant(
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
        notes: "V2-T12 核验",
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

  it("覆盖角色映射、deal 拦截、4 层防自买自卖、主体部分唯一索引、冷却撤回与不可篡改触发器", async () => {
    const { pool, db, redis, clock } = await createScratchDb("matrix");
    const admin = await createVerifiedMember(db, pool, redis, clock, "t12_admin", 5);
    const sellerMember = await createVerifiedMember(db, pool, redis, clock, "t12_seller", 3);
    const buyerMember = await createVerifiedMember(db, pool, redis, clock, "t12_buyer", 3);

    const personSeller = await createVerifiedMember(db, pool, redis, clock, "t12_nat_a", 3);
    const personAltAccount = await createVerifiedMember(db, pool, redis, clock, "t12_nat_b", 0);
    const indA = await createMerchantDraft(
      { db, redis, mailAdapter, clock },
      {
        accountId: personSeller.accountId,
        merchantType: "individual",
        displayName: "自然人A店",
        slug: "t12-ind-a",
        operatingCountryCode: "JP",
        identityCountryCode: "JP",
        identityDocType: "passport",
        identityNumber: "SHARED-NAT-ID-9988",
      }
    );
    const indAApp = await submitMerchantApplication(
      { db, redis, clock },
      { actorAccountId: personSeller.accountId, merchantPublicIdOrSlug: indA.publicId }
    );
    await adminReviewMerchantApplication(
      { db, redis, clock },
      { reviewerAccountId: admin.accountId, applicationPublicId: indAApp.publicId, decision: "verified", notes: "个人核验通过" }
    );

    const bizShared = await createVerifiedBusinessMerchant(db, redis, clock, admin.accountId, sellerMember.accountId, "t12-biz-shared");
    const tm1 = await createVerifiedMember(db, pool, redis, clock, "t12_tm1", 0);
    const tm2 = await createVerifiedMember(db, pool, redis, clock, "t12_tm2", 0);
    const editorUser = await createVerifiedMember(db, pool, redis, clock, "t12_editor", 0);

    for (const [acc, role] of [
      [tm1, "trade_manager"],
      [tm2, "trade_manager"],
      [editorUser, "editor"],
    ] as const) {
      await inviteMerchantMember(
        { db, redis, mailAdapter, clock },
        {
          merchantPublicIdOrSlug: bizShared.publicId,
          actorAccountId: sellerMember.accountId,
          actorUsername: sellerMember.username,
          invitedEmail: acc.email,
          role,
        }
      );
      await acceptMerchantMemberInvite(
        { db, redis, clock },
        {
          merchantPublicIdOrSlug: bizShared.publicId,
          actorAccountId: acc.accountId,
          rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
        }
      );
    }

    const bizCross = await createVerifiedBusinessMerchant(db, redis, clock, admin.accountId, buyerMember.accountId, "t12-biz-cross");
    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: bizCross.publicId,
        actorAccountId: buyerMember.accountId,
        actorUsername: buyerMember.username,
        invitedEmail: sellerMember.email,
        role: "editor",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: bizCross.publicId,
        actorAccountId: sellerMember.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );

    const dealTopic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t12-trade",
        authorAccountId: sellerMember.accountId,
        authorTrustLevel: 3,
        title: "Amazon 优惠情报",
        bodyMarkdown: "限时折扣信息",
        trade: { tradeKind: "deal" },
      }
    );
    await expect(
      createTradeIntent(
        { db, redis, clock },
        { topicPublicId: dealTopic.publicId, actorAccountId: buyerMember.accountId }
      )
    ).rejects.toMatchObject({ code: "TRADE_KIND_UNSUPPORTED", status: 400 });

    const sellTopic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t12-trade",
        authorAccountId: sellerMember.accountId,
        authorTrustLevel: 3,
        partyType: "merchant",
        merchantPublicId: bizShared.publicId,
        title: "企业售卖主机",
        bodyMarkdown: "高防 KVM",
        trade: { tradeKind: "sell", priceAmount: "199.50", currency: "USD" },
      }
    );
    const buyTopic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t12-trade",
        authorAccountId: buyerMember.accountId,
        authorTrustLevel: 3,
        title: "求购 GPU 服务器",
        bodyMarkdown: "求购 8 卡",
        trade: { tradeKind: "buy", priceAmount: "5000", currency: "USD" },
      }
    );

    // 验证 L1/L2/L3 自买自卖拦截（包含 Editor）
    await expect(
      createTradeIntent(
        { db, redis, clock },
        {
          topicPublicId: sellTopic.publicId,
          actorAccountId: tm1.accountId,
          requesterMerchantPublicId: bizShared.publicId,
        }
      )
    ).rejects.toMatchObject({ code: "SELF_TRADE_FORBIDDEN", status: 403 });

    await expect(
      createTradeIntent(
        { db, redis, clock },
        { topicPublicId: sellTopic.publicId, actorAccountId: editorUser.accountId }
      )
    ).rejects.toMatchObject({ code: "SELF_TRADE_FORBIDDEN", status: 403 });

    await expect(
      createTradeIntent(
        { db, redis, clock },
        {
          topicPublicId: sellTopic.publicId,
          actorAccountId: buyerMember.accountId,
          requesterMerchantPublicId: bizCross.publicId,
        }
      )
    ).rejects.toMatchObject({ code: "SELF_TRADE_FORBIDDEN", status: 403 });

    // 验证 Editor 不可代表商家发起意向
    await expect(
      createTradeIntent(
        { db, redis, clock },
        {
          topicPublicId: buyTopic.publicId,
          actorAccountId: editorUser.accountId,
          requesterMerchantPublicId: bizShared.publicId,
        }
      )
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_AUTHORIZED", status: 403 });

    // 验证 L4 同自然人同一证件在系统源头禁止跨账号再注册第二个个人商家马甲，且自身无法与个人商家互买
    const indTopic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t12-trade",
        authorAccountId: personSeller.accountId,
        authorTrustLevel: 3,
        partyType: "merchant",
        merchantPublicId: indA.publicId,
        title: "自然人A商品",
        bodyMarkdown: "个人商家货品",
        trade: { tradeKind: "sell", priceAmount: "50", currency: "JPY" },
      }
    );
    await expect(
      createMerchantDraft(
        { db, redis, mailAdapter, clock },
        {
          accountId: personAltAccount.accountId,
          merchantType: "individual",
          displayName: "自然人B马甲",
          slug: "t12-ind-b",
          operatingCountryCode: "JP",
          identityCountryCode: "JP",
          identityDocType: "passport",
          identityNumber: "SHARED-NAT-ID-9988",
        }
      )
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      createTradeIntent(
        { db, redis, clock },
        { topicPublicId: indTopic.publicId, actorAccountId: personSeller.accountId }
      )
    ).rejects.toMatchObject({ code: "SELF_TRADE_FORBIDDEN", status: 403 });

    // 同一企业两员工并发对 buyTopic 发起意向：主体部分唯一索引必拦截其一
    const concurrentReqs = await Promise.allSettled([
      createTradeIntent(
        { db, redis, clock },
        {
          topicPublicId: buyTopic.publicId,
          actorAccountId: tm1.accountId,
          requesterMerchantPublicId: bizShared.publicId,
          note: "TM1报价",
        }
      ),
      createTradeIntent(
        { db, redis, clock },
        {
          topicPublicId: buyTopic.publicId,
          actorAccountId: tm2.accountId,
          requesterMerchantPublicId: bizShared.publicId,
          note: "TM2报价",
        }
      ),
    ]);
    const okReq = concurrentReqs.filter((r) => r.status === "fulfilled");
    const errReq = concurrentReqs.filter((r) => r.status === "rejected");
    expect(okReq).toHaveLength(1);
    expect(errReq).toHaveLength(1);
    expect((errReq[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "INTENT_ALREADY_PENDING",
      status: 409,
    });

    const createdIntent = (
      okReq[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof createTradeIntent>>>
    ).value;
    expect(createdIntent.buyer.partyId).toBe(buyerMember.accountId);
    expect(createdIntent.seller.partyType).toBe("merchant");

    // 撤权 tm1 后，由现 Trade Manager (tm2) 接管撤回意向并检查邮箱通知排除 Editor
    await revokeMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: bizShared.publicId,
        actorAccountId: sellerMember.accountId,
        targetAccountPublicId: tm1.publicId,
      }
    );
    await expect(
      withdrawTradeIntent(
        { db, redis, clock },
        { intentPublicId: createdIntent.publicId, actorAccountId: tm1.accountId }
      )
    ).rejects.toMatchObject({ status: 403 });

    const withdrawn = await withdrawTradeIntent(
      { db, redis, clock },
      { intentPublicId: createdIntent.publicId, actorAccountId: tm2.accountId, reason: "库存调整" }
    );
    expect(withdrawn.status).toBe("Withdrawn");

    // 再次发起并由发帖方拒绝 -> 验证冷却与 #28 邮件，Editor 在 listMyTradeIntents 不可见企业意向
    const secondIntent = await createTradeIntent(
      { db, redis, clock },
      {
        topicPublicId: buyTopic.publicId,
        actorAccountId: tm2.accountId,
        requesterMerchantPublicId: bizShared.publicId,
      }
    );
    const editorView = await listMyTradeIntents(db, editorUser.accountId, { scope: "all" });
    expect(editorView).toHaveLength(0);

    const declined = await declineTradeIntent(
      { db, redis, clock },
      {
        intentPublicId: secondIntent.publicId,
        actorAccountId: buyerMember.accountId,
        reason: "规格不符合需求",
      }
    );
    expect(declined.status).toBe("Declined");

    await expect(
      createTradeIntent(
        { db, redis, clock },
        {
          topicPublicId: buyTopic.publicId,
          actorAccountId: tm2.accountId,
          requesterMerchantPublicId: bizShared.publicId,
        }
      )
    ).rejects.toMatchObject({ code: "INTENT_DECLINE_COOLDOWN", status: 429 });

    const mailCountBeforeDrain = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, clock);
    const newMails = mailAdapter.sentMessages.slice(mailCountBeforeDrain);
    const newSubjects = newMails.map((m) => m.subject);
    expect(newSubjects.some((s) => s.includes("撤回"))).toBe(true);
    expect(newSubjects.some((s) => s.includes("未被接受"))).toBe(true);
    expect(newMails.some((m) => m.to === editorUser.email)).toBe(false);

    // 验证 trade_intent_events 触发器禁止篡改与物理删除
    await expect(
      pool.query("UPDATE trade_intent_events SET reason = 'hacked'")
    ).rejects.toThrow(/append-only/i);
    await expect(pool.query("DELETE FROM trade_intent_events")).rejects.toThrow(/append-only/i);
  });

  it("高并发 Accept/Withdraw/TopicClose/Expire 零 40P01 死锁、多单二次确认与 ClosedByTopic 联动", async () => {
    const { pool, db, redis, clock } = await createScratchDb("race");
    const admin = await createVerifiedMember(db, pool, redis, clock, "t12_race_admin", 5);
    const sellerOwner = await createVerifiedMember(db, pool, redis, clock, "t12_race_owner", 0);
    const sellerTm = await createVerifiedMember(db, pool, redis, clock, "t12_race_tm", 0);
    const buyer1 = await createVerifiedMember(db, pool, redis, clock, "t12_race_b1", 0);
    const buyer2 = await createVerifiedMember(db, pool, redis, clock, "t12_race_b2", 0);
    const buyer3 = await createVerifiedMember(db, pool, redis, clock, "t12_race_b3", 0);
    const buyer4 = await createVerifiedMember(db, pool, redis, clock, "t12_race_b4", 0);
    const buyer5 = await createVerifiedMember(db, pool, redis, clock, "t12_race_b5", 0);

    const biz = await createVerifiedBusinessMerchant(db, redis, clock, admin.accountId, sellerOwner.accountId, "t12-race-biz");
    await inviteMerchantMember(
      { db, redis, mailAdapter, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerOwner.accountId,
        actorUsername: sellerOwner.username,
        invitedEmail: sellerTm.email,
        role: "trade_manager",
      }
    );
    await acceptMerchantMemberInvite(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        actorAccountId: sellerTm.accountId,
        rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
      }
    );

    const topic = await createTopic(
      { db, redis, clock },
      {
        nodeSlug: "t12-trade",
        authorAccountId: sellerOwner.accountId,
        authorTrustLevel: 0,
        partyType: "merchant",
        merchantPublicId: biz.publicId,
        title: "并发原子建单测试商品",
        bodyMarkdown: "多库存服务",
        trade: { tradeKind: "sell", priceAmount: "88.00", currency: "USD" },
      }
    );

    // 1. 并发双 Accept：仅成 1 笔正式交易，无死锁
    const intent1 = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: buyer1.accountId }
    );
    const dualAccept = await Promise.allSettled([
      acceptTradeIntent({ db, redis, clock }, { intentPublicId: intent1.publicId, actorAccountId: sellerOwner.accountId }),
      acceptTradeIntent({ db, redis, clock }, { intentPublicId: intent1.publicId, actorAccountId: sellerTm.accountId }),
    ]);
    expect(dualAccept.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failedAccept = dualAccept.filter((r) => r.status === "rejected")[0] as PromiseRejectedResult;
    expect(failedAccept.reason).toMatchObject({ code: "INTENT_ALREADY_DECIDED", status: 409 });

    const txForIntent1 = await db
      .select()
      .from(tradeTransactions)
      .where(eq(tradeTransactions.topicPublicId, topic.publicId));
    expect(txForIntent1).toHaveLength(1);
    expect(txForIntent1[0]!.priceAmountSnapshot).toBe("88.00000000");
    expect(txForIntent1[0]!.currencySnapshot).toBe("USD");

    // 2. 多笔交易二次确认
    const intent2 = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: buyer2.accountId }
    );
    await expect(
      acceptTradeIntent({ db, redis, clock }, { intentPublicId: intent2.publicId, actorAccountId: sellerOwner.accountId })
    ).rejects.toMatchObject({
      code: "MULTI_TRANSACTION_CONFIRM_REQUIRED",
      status: 409,
      details: { activeTransactionCount: 1 },
    });
    const accepted2 = await acceptTradeIntent(
      { db, redis, clock },
      {
        intentPublicId: intent2.publicId,
        actorAccountId: sellerOwner.accountId,
        confirmMultiTransaction: true,
      }
    );
    expect(accepted2.transaction.status).toBe("InProgress");

    // 3. 并发 Accept vs Withdraw（零 40P01 死锁，二者一成一败）
    const intent3 = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: buyer3.accountId }
    );
    const acceptVsWithdraw = await Promise.allSettled([
      acceptTradeIntent(
        { db, redis, clock },
        { intentPublicId: intent3.publicId, actorAccountId: sellerTm.accountId, confirmMultiTransaction: true }
      ),
      withdrawTradeIntent(
        { db, redis, clock },
        { intentPublicId: intent3.publicId, actorAccountId: buyer3.accountId }
      ),
    ]);
    expect(acceptVsWithdraw.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(acceptVsWithdraw.filter((r) => r.status === "rejected")).toHaveLength(1);

    // 4. 自动过期 Worker：推进时间超过 72h 后先过期 intent4，确认过期后无法 Accept 并收到 #30 邮件
    const intent4 = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: buyer4.accountId }
    );
    clock.advanceBy(73 * 3600_000);
    const expireScan = (await executeWorkerJobPayload(db, TRADE_INTENT_EXPIRY_SCAN_JOB_NAME, {}, { clock })) as {
      expiredCount: number;
    };
    expect(expireScan.expiredCount).toBe(1);
    await expect(
      acceptTradeIntent(
        { db, redis, clock },
        { intentPublicId: intent4.publicId, actorAccountId: sellerOwner.accountId, confirmMultiTransaction: true }
      )
    ).rejects.toMatchObject({ code: "INTENT_ALREADY_DECIDED", status: 409 });

    // 5. 并发 Accept vs Topic Close（全局锁序零 40P01 死锁）+ Outbox ClosedByTopic 联动
    const intent5 = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: buyer5.accountId }
    );
    const raceClose = await Promise.allSettled([
      acceptTradeIntent(
        { db, redis, clock },
        { intentPublicId: intent5.publicId, actorAccountId: sellerOwner.accountId, confirmMultiTransaction: true }
      ),
      transitionTradeStatusByAuthor(db, {
        topicPublicId: topic.publicId,
        actorAccountId: sellerOwner.accountId,
        targetStatus: "Closed",
        reason: "结束公开招募",
        now: clock.now(),
      }),
    ]);
    expect(raceClose[1]!.status).toBe("fulfilled");
    if (raceClose[0]!.status === "rejected") {
      expect((raceClose[0]!.reason as { code?: string }).code).toBe("TOPIC_NOT_ACTIVE");
    }

    // 重开后若已有新 Pending，然后再关闭一次确保 ClosedByTopic Worker 联动 & 重开不恢复旧意向
    await transitionTradeStatusByAuthor(db, {
      topicPublicId: topic.publicId,
      actorAccountId: sellerOwner.accountId,
      targetStatus: "Active",
      reason: "测试重开",
      now: new Date(clock.now().getTime() + 1000),
    });
    const postReopenBuyer = await createVerifiedMember(db, pool, redis, clock, "t12_reopen_b", 0);
    const pendingToBeClosed = await createTradeIntent(
      { db, redis, clock },
      { topicPublicId: topic.publicId, actorAccountId: postReopenBuyer.accountId }
    );
    await transitionTradeStatusByAuthor(db, {
      topicPublicId: topic.publicId,
      actorAccountId: sellerOwner.accountId,
      targetStatus: "Closed",
      reason: "二次关帖",
      now: new Date(clock.now().getTime() + 2000),
    });

    const sentBeforeOutbox = mailAdapter.sentMessages.length;
    await drainOutbox(db, redis, clock);
    const rowAfterClose = await db
      .select()
      .from(tradeIntents)
      .where(eq(tradeIntents.publicId, pendingToBeClosed.publicId));
    expect(rowAfterClose[0]!.status).toBe("ClosedByTopic");

    // 再次恢复 Active，旧 ClosedByTopic 意向绝不自动恢复；既成交易保持完好
    await transitionTradeStatusByAuthor(db, {
      topicPublicId: topic.publicId,
      actorAccountId: sellerOwner.accountId,
      targetStatus: "Active",
      reason: "第三次重开",
      now: new Date(clock.now().getTime() + 3000),
    });
    const rowAfterReopen = await db
      .select()
      .from(tradeIntents)
      .where(eq(tradeIntents.publicId, pendingToBeClosed.publicId));
    expect(rowAfterReopen[0]!.status).toBe("ClosedByTopic");

    const allTxs = await db
      .select()
      .from(tradeTransactions)
      .where(eq(tradeTransactions.topicPublicId, topic.publicId));
    expect(allTxs.length).toBeGreaterThanOrEqual(2);
    expect(allTxs.every((t) => t.status === "InProgress")).toBe(true);

    const workerMails = mailAdapter.sentMessages.slice(sentBeforeOutbox).map((m) => m.subject);
    expect(workerMails.some((s) => s.includes("超时自动过期"))).toBe(true);
    expect(workerMails.some((s) => s.includes("原主题关闭而失效"))).toBe(true);
  });
});
