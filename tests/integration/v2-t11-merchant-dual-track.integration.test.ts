import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAppend,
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
  acceptMerchantMemberInvite,
  adminReviewMerchantApplication,
  adminSetMerchantOperatingStatus,
  createMerchantDraft,
  getPublicMerchantProfile,
  inviteMerchantMember,
  revokeMerchantMember,
  submitMerchantApplication,
} from "@/modules/merchant";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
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

describe("V2-T11 商家公开主页、TL0 双轨豁免发 Trade Topic、企业接管与失格自动关帖集成测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];
  const createdRedises: ReturnType<typeof createRedisClient>[] = [];
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t11_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    const redis = createRedisClient(redisUrl, { keyPrefix: `${dbName}:` });
    createdRedises.push(redis);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    const db = createDatabase(pool);
    const clock = new FakeClock(new Date("2026-06-01T00:00:00.000Z"));
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com"],
        actorLabel: "t11-setup",
        reason: "V2-T11 allowlist",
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
        notes: "V2-T11 JP",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "t11-tab", name: "T11频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t11-tab", slug: "t11-trade", name: "T11交易", isTradeEnabled: true, sortOrder: 1 },
      ],
    });
    return { pool, db, redis, clock };
  }

  async function createVerifiedUser(
    pool: Pool,
    db: ReturnType<typeof createDatabase>,
    redis: ReturnType<typeof createRedisClient>,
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
    await pool.query("UPDATE accounts SET residence_country_code = 'JP' WHERE public_id = $1", [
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

  it("TL0 Verified 商家可发含外链 Trade Topic（且 TL 保持 0），Editor 禁发，原发帖员工撤权后现 Trade Manager 接管改状态与 Append，Suspended 后自动关闭活跃帖", async () => {
    const { pool, db, redis, clock } = await createScratchDb("dual");
    const owner = await createVerifiedUser(pool, db, redis, clock, "t11_own", "t11_own@example.com", "10.11.0.1");
    const tm1 = await createVerifiedUser(pool, db, redis, clock, "t11_tm1", "t11_tm1@example.com", "10.11.0.2");
    const tm2 = await createVerifiedUser(pool, db, redis, clock, "t11_tm2", "t11_tm2@example.com", "10.11.0.3");
    const editor = await createVerifiedUser(pool, db, redis, clock, "t11_ed", "t11_ed@example.com", "10.11.0.4");
    const adm = await createVerifiedUser(pool, db, redis, clock, "t11_adm", "t11_adm@example.com", "10.11.0.5");

    const biz = await createMerchantDraft(
      { db, redis, mailAdapter, clock },
      {
        accountId: owner.accountId,
        merchantType: "business",
        displayName: "东京节点株式会社",
        slug: "tokyo-node-kk",
        registrationCountryCode: "JP",
        legalName: "PRIVATE_CORP_LEGAL_NAME_DO_NOT_LEAK",
      }
    );

    // 1. 公开主页视图严禁泄露 legalName
    const pubProfile = await getPublicMerchantProfile(db, biz.slug);
    expect(JSON.stringify(pubProfile)).not.toContain("PRIVATE_CORP_LEGAL_NAME_DO_NOT_LEAK");

    // 未核验（pending_verification）禁止通过商家通道发帖 -> 409 MERCHANT_NOT_VERIFIED
    await expect(
      createTopic(
        { db, redis, clock, appUrl: "https://hellopit.example" },
        {
          authorAccountId: owner.accountId,
          authorTrustLevel: 0,
          partyType: "merchant",
          merchantPublicId: biz.publicId,
          nodeSlug: "t11-trade",
          title: "未核验商家试图发帖",
          bodyMarkdown: "测试正文",
          trade: { tradeKind: "sell", priceAmount: "100", currency: "JPY" },
        }
      )
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_VERIFIED", status: 409 });

    // 2. 审批通过为 Verified；加入 tm1, tm2 (trade_manager) 与 editor (editor)
    const app = await submitMerchantApplication(
      { db, redis, clock },
      { merchantPublicIdOrSlug: biz.publicId, actorAccountId: owner.accountId }
    );
    await adminReviewMerchantApplication(
      { db, redis, clock },
      { applicationPublicId: app.publicId, reviewerAccountId: adm.accountId, decision: "verified", notes: "核验通过" }
    );

    for (const [u, role] of [
      [tm1, "trade_manager"],
      [tm2, "trade_manager"],
      [editor, "editor"],
    ] as const) {
      await inviteMerchantMember(
        { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
        {
          merchantPublicIdOrSlug: biz.publicId,
          actorAccountId: owner.accountId,
          actorUsername: owner.username,
          invitedEmail: u.email,
          role,
        }
      );
      await acceptMerchantMemberInvite(
        { db, redis, clock },
        {
          merchantPublicIdOrSlug: biz.publicId,
          actorAccountId: u.accountId,
          rawToken: extractToken(mailAdapter.sentMessages.at(-1)!.text),
        }
      );
    }

    // Editor 严禁代表商家发 Trade Topic -> 403
    await expect(
      createTopic(
        { db, redis, clock, appUrl: "https://hellopit.example" },
        {
          authorAccountId: editor.accountId,
          authorTrustLevel: 5,
          partyType: "merchant",
          merchantPublicId: biz.publicId,
          nodeSlug: "t11-trade",
          title: "Editor 越权试图代表商家发帖",
          bodyMarkdown: "测试正文",
          trade: { tradeKind: "sell", priceAmount: "50", currency: "JPY" },
        }
      )
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_AUTHORIZED", status: 403 });

    // 3. TL0 Trade Manager (tm1) 以普通个人身份发帖被 TL3 门槛拒绝，但以 Verified Merchant 身份可成功发布含外链的 Trade Topic
    await expect(
      createTopic(
        { db, redis, clock, appUrl: "https://hellopit.example" },
        {
          authorAccountId: tm1.accountId,
          authorTrustLevel: 0,
          nodeSlug: "t11-trade",
          title: "TL0 个人试图发 Trade Topic",
          bodyMarkdown: "个人发帖",
          trade: { tradeKind: "sell", priceAmount: "99", currency: "JPY" },
        }
      )
    ).rejects.toMatchObject({ code: "TRADE_TL3_REQUIRED", status: 403 });

    const createdTopic = await createTopic(
      { db, redis, clock, appUrl: "https://hellopit.example", merchantNewTopicLimitPerWindow: 2 },
      {
        authorAccountId: tm1.accountId,
        authorTrustLevel: 0,
        partyType: "merchant",
        merchantPublicId: biz.publicId,
        nodeSlug: "t11-trade",
        title: "Verified 商家首贴：高性能独服",
        bodyMarkdown: "官网详情：https://status.example.com/jp",
        trade: { tradeKind: "service", priceAmount: "9800", currency: "JPY" },
      }
    );
    expect(createdTopic.authorPartyType).toBe("merchant");
    expect(createdTopic.merchant?.publicId).toBe(biz.publicId);

    // 验证 TL 仍保持 0
    const tm1Tl = await pool.query<{ trust_level: number }>(
      "SELECT trust_level FROM accounts WHERE id = $1",
      [tm1.accountId]
    );
    expect(tm1Tl.rows[0]?.trust_level).toBe(0);

    // 独立新认证商家频控（限制设为 2）：第 2 贴成功，第 3 贴返回 429 MERCHANT_POST_RATE_LIMITED
    const topic2 = await createTopic(
      { db, redis, clock, appUrl: "https://hellopit.example", merchantNewTopicLimitPerWindow: 2 },
      {
        authorAccountId: owner.accountId,
        authorTrustLevel: 0,
        partyType: "merchant",
        merchantPublicId: biz.publicId,
        nodeSlug: "t11-trade",
        title: "Verified 商家第二贴：备用路线",
        bodyMarkdown: "详情正文",
        trade: { tradeKind: "sell", priceAmount: "2000", currency: "JPY" },
      }
    );
    await expect(
      createTopic(
        { db, redis, clock, appUrl: "https://hellopit.example", merchantNewTopicLimitPerWindow: 2 },
        {
          authorAccountId: owner.accountId,
          authorTrustLevel: 0,
          partyType: "merchant",
          merchantPublicId: biz.publicId,
          nodeSlug: "t11-trade",
          title: "Verified 商家第三贴：超限",
          bodyMarkdown: "超限测试",
          trade: { tradeKind: "sell", priceAmount: "3000", currency: "JPY" },
        }
      )
    ).rejects.toMatchObject({ code: "MERCHANT_POST_RATE_LIMITED", status: 429 });

    // 4. 原发帖员工 tm1 离职撤权后，不能再改原帖或 Append；另一授权 tm2 可以接管修改原帖状态并 Append！
    await revokeMerchantMember(
      { db, redis, clock },
      { merchantPublicIdOrSlug: biz.publicId, actorAccountId: owner.accountId, targetAccountPublicId: tm1.publicId }
    );
    await expect(
      transitionTradeStatusByAuthor(db, {
        topicPublicId: createdTopic.publicId,
        actorAccountId: tm1.accountId,
        targetStatus: "Completed",
      })
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_AUTHORIZED", status: 403 });

    const appended = await createAppend(
      { db, redis, clock },
      {
        targetType: "topic",
        targetPublicId: createdTopic.publicId,
        actorAccountId: tm2.accountId,
        actorTrustLevel: 0,
        bodyMarkdown: "企业接管补充：库存已补足",
      }
    );
    expect(appended.seq).toBe(1);

    const transitioned = await transitionTradeStatusByAuthor(db, {
      topicPublicId: createdTopic.publicId,
      actorAccountId: tm2.accountId,
      targetStatus: "Completed",
      reason: "企业接管结单",
    });
    expect(transitioned.toStatus).toBe("Completed");

    // 5. 商家转为 Suspended 后，事件通知 Worker 自动将尚处于 Active 的 topic2 置为 Closed（历史仍可查），且禁止再用商家通道重开
    await adminSetMerchantOperatingStatus(
      { db, redis, clock },
      {
        merchantPublicIdOrSlug: biz.publicId,
        adminAccountId: adm.accountId,
        nextStatus: "suspended",
        reason: "合规冻结商家资格",
      }
    );
    await executeWorkerJobPayload(
      db,
      "merchant.status.changed.v1",
      { merchantId: biz.id, action: "suspended" },
      { clock }
    );
    const t2Row = await pool.query<{ trade_status: string }>(
      "SELECT td.trade_status FROM trade_details td JOIN topics t ON t.id = td.topic_id WHERE t.public_id = $1",
      [topic2.publicId]
    );
    expect(t2Row.rows[0]?.trade_status).toBe("Closed");

    await expect(
      transitionTradeStatusByAuthor(db, {
        topicPublicId: topic2.publicId,
        actorAccountId: owner.accountId,
        targetStatus: "Active",
      })
    ).rejects.toMatchObject({ code: "MERCHANT_NOT_VERIFIED", status: 409 });
  });
});
