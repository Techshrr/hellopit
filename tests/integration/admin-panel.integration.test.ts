import crypto from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTopic, type DiscussionDeps } from "@/modules/discussion";
import {
  CREDIT_POLICY_CONFIG_KEY,
  runTrustLevelEvaluationBatch,
  TRUST_LEVEL_POLICY_CONFIG_KEY,
} from "@/modules/engagement";
import {
  bootstrapEmailDomainAllowlist,
  getPublicAuthorsByIds,
  getSessionContext,
  handleGitHubOAuthCallback,
  loginWithPassword,
  registerWithEmail,
  startGitHubOAuthFlow,
  verifyEmailWithToken,
} from "@/modules/identity";
import { accounts, inviteCodes, sessions } from "@/modules/identity/schema";
import {
  adminAssignModerator,
  adminBanAccountPermanently,
  adminClearTrustLevelOverride,
  adminCreateInviteCode,
  adminCreateNode,
  adminCreateTab,
  adminGetAccountTrustLevel,
  adminRevokeInviteCode,
  adminSetRegistrationMode,
  adminSetTrustLevelOverride,
  adminUpdateNode,
  adminUpdateSystemConfig,
  listModerationLogs,
  ModerationError,
} from "@/modules/moderation";
import { seedTaxonomy } from "@/modules/taxonomy";
import {
  FakeGitHubOAuthAdapter,
  FakeMailAdapter,
  FakeTurnstileAdapter,
} from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, type Database } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing");
  return decodeURIComponent(m[1]);
}

describe("T21 Admin 治理后台：Tab/Node 编排、TL 手动调整与解除、邀请制并发抢注与永久封禁集成测试", () => {
  const adminPool = new Pool({ connectionString: databaseUrl });
  const dbName = `hp_t21_admin_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(databaseUrl, dbName);
  let pool!: Pool;
  let db!: Database;
  const redis = createRedisClient(redisUrl, { keyPrefix: `${dbName}:` });
  const rawRedis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const githubAdapter = new FakeGitHubOAuthAdapter();
  const clock = new FakeClock(new Date("2026-12-01T00:00:00.000Z"));

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanAll() {
    await pool.query(
      "TRUNCATE TABLE invite_codes, notifications, outbox_events, processed_jobs, moderation_logs, node_moderators, reports, search_documents, credit_ledger, daily_checkins, upvotes, bookmarks, watches, topic_ignores, appends, replies, trade_status_history, trade_details, topics, media_assets, oauth_identities, auth_tokens, sessions, username_aliases, accounts, nodes, tabs, system_configs RESTART IDENTITY CASCADE"
    );
    const keys = await rawRedis.keys(`${dbName}:*`);
    if (keys.length > 0) {
      await rawRedis.del(...keys);
    }
    await bootstrapEmailDomainAllowlist(
      { db, redis, clock },
      {
        domains: ["example.com", "b.com"],
        actorLabel: "vitest-admin-panel-cleanall",
        reason: "Restore isolated test allowlist after CASCADE truncate",
        source: "test_setup",
      }
    );
    mailAdapter.clear();
  }

  async function createVerifiedUser(
    username: string,
    role: "member" | "moderator" | "admin" = "member"
  ) {
    const email = `${username}@example.com`;
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter, clock },
      {
        email,
        username,
        password: "Password!234",
        turnstileToken: "pass",
        remoteIp: "10.211.0.1",
      }
    );
    const mail = mailAdapter.sentMessages.filter((m) => m.to === email).at(-1)!;
    await verifyEmailWithToken({ db, clock }, { token: extractToken(mail.text) });

    const rows = await db
      .select({ id: accounts.id, publicId: accounts.publicId })
      .from(accounts)
      .where(eq(accounts.publicId, reg.user.publicId))
      .limit(1);
    const row = rows[0]!;

    if (role !== "member") {
      await db.update(accounts).set({ role }).where(eq(accounts.id, row.id));
    }
    return {
      accountId: row.id,
      publicId: row.publicId,
      username,
      email,
      rawToken: reg.rawToken,
      role,
    };
  }

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
  }, 60_000);

  beforeEach(async () => {
    await cleanAll();
  });

  afterAll(async () => {
    const keys = await rawRedis.keys(`${dbName}:*`).catch(() => []);
    if (keys.length > 0) {
      await rawRedis.del(...keys).catch(() => undefined);
    }
    await rawRedis.quit().catch(() => rawRedis.disconnect());
    await redis.quit().catch(() => redis.disconnect());
    await pool?.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  it("非 Admin 角色禁止调用后台管理服务；Tab/Node CRUD 与节点版主授权自动升降级及审计日志完整闭环", async () => {
    await seedTaxonomy(db, {
      tabs: [{ slug: "base", name: "基础频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "base", slug: "general", name: "综合讨论", sortOrder: 1 }],
    });

    const admin = await createVerifiedUser("t21_admin", "admin");
    const mod = await createVerifiedUser("t21_mod", "moderator");
    const member = await createVerifiedUser("t21_member", "member");

    // 1. 非 Admin 全面拦截 403
    for (const nonAdmin of [
      { accountId: member.accountId, role: "member" },
      { accountId: mod.accountId, role: "moderator" },
    ]) {
      await expect(
        adminCreateTab(db, nonAdmin, { slug: "hack", name: "非法频道" })
      ).rejects.toMatchObject({ status: 403, code: "ADMIN_REQUIRED" });
      await expect(
        adminSetRegistrationMode(db, nonAdmin, { mode: "invite_only" })
      ).rejects.toMatchObject({ status: 403, code: "ADMIN_REQUIRED" });
      await expect(
        adminSetTrustLevelOverride(db, nonAdmin, {
          targetIdentifier: member.publicId,
          targetLevel: 4,
          reason: "unauthorized",
        })
      ).rejects.toMatchObject({ status: 403, code: "ADMIN_REQUIRED" });
    }

    const adminActor = { accountId: admin.accountId, role: "admin" };

    // 2. Tab / Node CRUD + 交易属性调整
    const newTab = await adminCreateTab(db, adminActor, {
      slug: "market",
      name: "交易市场",
      sortOrder: 5,
      reason: "上线交易板块",
    });
    expect(newTab.slug).toBe("market");

    const newNode = await adminCreateNode(db, adminActor, {
      tabSlug: "market",
      slug: "hardware",
      name: "硬件交易",
      isTradeEnabled: false,
      sortOrder: 1,
    });
    expect(newNode.isTradeEnabled).toBe(false);

    const toggledNode = await adminUpdateNode(db, adminActor, "hardware", {
      isTradeEnabled: true,
      name: "二手硬件交易",
      reason: "启用 Trade Topic 权限",
    });
    expect(toggledNode.isTradeEnabled).toBe(true);
    expect(toggledNode.name).toBe("二手硬件交易");

    // 3. 节点级 Moderator 授权与撤回最后范围时自动降级回 member
    const granted = await adminAssignModerator(db, adminActor, {
      targetIdentifier: member.publicId,
      scope: "node",
      nodeSlug: "hardware",
      reason: "任命硬件版主",
    });
    expect(granted.role).toBe("moderator");

    const revoked = await adminAssignModerator(db, adminActor, {
      targetIdentifier: member.publicId,
      scope: "node",
      nodeSlug: "hardware",
      revoke: true,
      reason: "任期结束撤回授权",
    });
    expect(revoked.role).toBe("member");

    const logs = await listModerationLogs(db, adminActor, { limit: 20 });
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining([
        "taxonomy_tab_create",
        "taxonomy_node_create",
        "taxonomy_node_update",
        "node_moderator_grant",
        "node_moderator_revoke",
      ])
    );
  });

  it("Admin 手动调整 TL 后自动评估 Worker 严禁覆写；显式解除覆盖后立即恢复自动评估并全量审计", async () => {
    const admin = await createVerifiedUser("t21_tl_admin", "admin");
    const member = await createVerifiedUser("t21_tl_member", "member");
    const adminActor = { accountId: admin.accountId, role: "admin" };

    // 显式写入配置化的 TL 策略与 Credit 策略
    await adminUpdateSystemConfig(db, adminActor, {
      key: CREDIT_POLICY_CONFIG_KEY,
      value: {
        checkinPoints: 5,
        topicUpvotePoints: 2,
        replyUpvotePoints: 1,
        dailyCreditCap: 50,
        mutualUpvoteCooldownMinutes: 60,
      },
      reason: "初始化测试积分策略",
    });

    await adminUpdateSystemConfig(db, adminActor, {
      key: TRUST_LEVEL_POLICY_CONFIG_KEY,
      value: {
        levels: [
          {
            level: 1,
            minAccountAgeDays: 0,
            minActiveDays: 0,
            minCredit: 100,
            minContentCount: 0,
          },
          {
            level: 3,
            minAccountAgeDays: 0,
            minActiveDays: 0,
            minCredit: 500,
            minContentCount: 10,
          },
        ],
      },
      reason: "初始化测试 TL 策略",
    });

    // 手动覆盖 member 到 TL3
    const overrideRes = await adminSetTrustLevelOverride(db, adminActor, {
      targetIdentifier: member.publicId,
      targetLevel: 3,
      reason: "社区突出贡献特批 TL3",
    });
    expect(overrideRes.overview.effectiveLevel).toBe(3);
    expect(overrideRes.overview.manualOverride).toBe(true);

    // Worker 自动评估运行时（member 积分为 0，按规则应为 TL0）：不得覆盖手动 TL3
    const summaryDuringOverride = await runTrustLevelEvaluationBatch({ db, clock });
    expect(summaryDuringOverride.skippedManualOverrideCount).toBeGreaterThanOrEqual(1);

    const afterWorker = await adminGetAccountTrustLevel(db, adminActor, member.publicId);
    expect(afterWorker.overview.effectiveLevel).toBe(3);
    expect(afterWorker.overview.manualOverride).toBe(true);

    // 显式解除手动覆盖（强制记录原因）
    const cleared = await adminClearTrustLevelOverride(db, adminActor, {
      targetIdentifier: member.publicId,
      reason: "恢复由自动规则驱动",
    });
    expect(cleared.overview.manualOverride).toBe(false);
    expect(cleared.overview.effectiveLevel).toBe(0);

    await runTrustLevelEvaluationBatch({ db, clock });
    const afterClearWorker = await adminGetAccountTrustLevel(db, adminActor, member.publicId);
    expect(afterClearWorker.overview.effectiveLevel).toBe(0);

    const logs = await listModerationLogs(db, adminActor, {
      targetPublicId: member.publicId,
    });
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["trust_level_override", "trust_level_override_clear"])
    );
  });

  it("开启仅邀请码注册后无码/作废码/OAuth 新注册被拒；10 并发抢注同一一次性邀请码严格仅 1 人成功", async () => {
    const admin = await createVerifiedUser("t21_inv_admin", "admin");
    const adminActor = { accountId: admin.accountId, role: "admin" };

    await adminSetRegistrationMode(db, adminActor, {
      mode: "invite_only",
      reason: "灰度内测关闭开放注册",
    });

    // 无邀请码被拒
    await expect(
      registerWithEmail(
        { db, redis, mailAdapter, turnstileAdapter, clock },
        {
          email: "noinvite@example.com",
          username: "noinvite_user",
          password: "Password!234",
          turnstileToken: "pass",
          remoteIp: "10.211.0.10",
        }
      )
    ).rejects.toMatchObject({ status: 403, code: "INVITE_CODE_REQUIRED" });

    // 作废的邀请码被拒
    const revokedInvite = await adminCreateInviteCode(db, adminActor, {
      note: "测试作废",
    });
    await adminRevokeInviteCode(db, adminActor, { publicId: revokedInvite.publicId });
    await expect(
      registerWithEmail(
        { db, redis, mailAdapter, turnstileAdapter, clock },
        {
          email: "revokedinv@example.com",
          username: "revoked_user",
          password: "Password!234",
          turnstileToken: "pass",
          inviteCode: revokedInvite.code,
          remoteIp: "10.211.0.11",
        }
      )
    ).rejects.toMatchObject({ status: 403, code: "INVITE_CODE_INVALID" });

    // GitHub OAuth 首次注册同样受 invite_only 拦截
    githubAdapter.registerCode("gh-invite-block", {
      githubUserId: "990021",
      login: "gh_blocked_newbie",
      email: "ghblocked@example.com",
      emailVerified: true,
    });
    const oauthStart = await startGitHubOAuthFlow(
      { db, redis, mailAdapter, turnstileAdapter, githubOAuthAdapter: githubAdapter, clock },
      { intent: "login" }
    );
    await expect(
      handleGitHubOAuthCallback(
        { db, redis, mailAdapter, turnstileAdapter, githubOAuthAdapter: githubAdapter, clock },
        {
          code: "gh-invite-block",
          state: oauthStart.state,
          flowSecret: oauthStart.flowSecret,
          remoteIp: "10.211.0.12",
        }
      )
    ).rejects.toMatchObject({ status: 403, code: "INVITE_ONLY_REGISTRATION" });

    // 10 个并发请求同时抢注同 1 个一次性邀请码 -> 严格 1 成功 9 失败
    const singleInvite = await adminCreateInviteCode(db, adminActor, {
      note: "并发抢注唯一邀请码",
    });

    const raceResults = await Promise.allSettled(
      Array.from({ length: 10 }, (_, idx) =>
        registerWithEmail(
          { db, redis, mailAdapter, turnstileAdapter, clock },
          {
            email: `race_${idx}@example.com`,
            username: `race_user_${idx}`,
            password: "Password!234",
            turnstileToken: "pass",
            inviteCode: singleInvite.code,
            remoteIp: `10.211.1.${idx + 1}`,
          }
        )
      )
    );

    const fulfilled = raceResults.filter((r) => r.status === "fulfilled");
    const rejected = raceResults.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);

    const invRow = await db
      .select({ usedByAccountId: inviteCodes.usedByAccountId })
      .from(inviteCodes)
      .where(eq(inviteCodes.publicId, singleInvite.publicId))
      .limit(1);
    expect(invRow[0]?.usedByAccountId).not.toBeNull();
  });

  it("永久封禁立即撤销目标全部 PG 与 Redis Session、阻断后续登录、标记历史内容并记录 Moderation Log", async () => {
    await seedTaxonomy(db, {
      tabs: [{ slug: "tech", name: "技术", sortOrder: 1 }],
      nodes: [{ tabSlug: "tech", slug: "dev", name: "开发", sortOrder: 1 }],
    });

    const admin = await createVerifiedUser("t21_ban_admin", "admin");
    const victim = await createVerifiedUser("t21_ban_victim", "member");
    const adminActor = { accountId: admin.accountId, role: "admin" };

    // 受害者先以密码再登录一次产生第二个活跃 Session，并发布一条 Topic
    const loginRes = await loginWithPassword(
      { db, redis, mailAdapter, turnstileAdapter, clock },
      {
        email: victim.email,
        password: "Password!234",
        remoteIp: "10.211.0.20",
      }
    );

    expect(
      await getSessionContext({ db, redis, clock }, victim.rawToken)
    ).not.toBeNull();
    expect(
      await getSessionContext({ db, redis, clock }, loginRes.rawToken)
    ).not.toBeNull();

    await createTopic(makeDiscussionDeps(), {
      authorAccountId: victim.accountId,
      authorTrustLevel: 0,
      nodeSlug: "dev",
      title: "封禁前的公开主题帖",
      bodyMarkdown: "测试永久封禁后的作者标识留痕。",
    });

    // 禁止管理员通过该接口封禁自己或未知原因
    await expect(
      adminBanAccountPermanently({ db, redis, clock }, adminActor, {
        targetIdentifier: admin.publicId,
        reason: "self ban test",
      })
    ).rejects.toBeInstanceOf(ModerationError);

    // 执行永久封禁
    const banResult = await adminBanAccountPermanently(
      { db, redis, clock },
      adminActor,
      {
        targetIdentifier: victim.publicId,
        reason: "严重垃圾广告投放行为",
      }
    );
    expect(banResult.newStatus).toBe("banned");
    expect(banResult.revokedSessions).toBeGreaterThanOrEqual(2);

    // 两个历史 Session 在 Redis 与 PG 均即时失效
    expect(await getSessionContext({ db, redis, clock }, victim.rawToken)).toBeNull();
    expect(await getSessionContext({ db, redis, clock }, loginRes.rawToken)).toBeNull();
    const activePgSessions = await db
      .select({ revokedAt: sessions.revokedAt })
      .from(sessions)
      .where(eq(sessions.accountId, victim.accountId));
    expect(activePgSessions.every((s) => s.revokedAt !== null)).toBe(true);

    // 再次登录被拒
    await expect(
      loginWithPassword(
        { db, redis, mailAdapter, turnstileAdapter, clock },
        {
          email: victim.email,
          password: "Password!234",
          remoteIp: "10.211.0.21",
        }
      )
    ).rejects.toMatchObject({ status: 403, code: "ACCOUNT_BANNED" });

    // 作者公开摘要暴露 banned: true 标识（保留讨论记录与治理标记）
    const authorMap = await getPublicAuthorsByIds(db, [victim.accountId]);
    expect(authorMap.get(victim.accountId)?.banned).toBe(true);

    const banLogs = await listModerationLogs(db, adminActor, {
      action: "account_ban_permanent",
      targetPublicId: victim.publicId,
    });
    expect(banLogs).toHaveLength(1);
    expect(banLogs[0]?.afterState).toContain("banned");
  });
});
