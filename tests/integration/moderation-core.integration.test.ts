import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createReply,
  createTopic,
  getPublicTopicByPublicId,
  listTopics,
  type DiscussionDeps,
} from "@/modules/discussion";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import {
  assignNodeModerator,
  createReport,
  listModerationLogs,
  listReports,
  moderateMoveTopicNode,
  moderateMuteAccount,
  moderateTopicFlag,
  resolveReport,
} from "@/modules/moderation";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing");
  return decodeURIComponent(m[1]);
}

describe("T19 Moderation Core 举报、日志、节点级权限边界、Sink、禁言与节点移动集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-11-01T00:00:00.000Z"));

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-11-01T00:00:00.000Z"));
    await pool.query(
      "DELETE FROM moderation_logs WHERE actor_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't19_%')"
    );
    await pool.query(
      "DELETE FROM reports WHERE reporter_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't19_%')"
    );
    await pool.query(
      "DELETE FROM node_moderators WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't19_%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 't19-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[T19]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't19_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't19-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't19-%'");
    const keys = [
      ...(await redis.keys("*10.190.*")),
      ...(await redis.keys("*t19_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
  });

  beforeEach(async () => {
    await cleanup();
    await seedTaxonomy(db, {
      tabs: [{ slug: "t19-tab", name: "T19频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t19-tab", slug: "t19-node-a", name: "T19节点A", sortOrder: 1 },
        {
          tabSlug: "t19-tab",
          slug: "t19-trade-b",
          name: "T19交易节点B",
          isTradeEnabled: true,
          sortOrder: 2,
        },
        {
          tabSlug: "t19-tab",
          slug: "t19-trade-c",
          name: "T19交易节点C",
          isTradeEnabled: true,
          sortOrder: 3,
        },
      ],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createAccount(username: string, role: string, trustLevel = 3) {
    const reg = await registerWithEmail(
      {
        db,
        redis,
        mailAdapter,
        turnstileAdapter,
        clock,
        appUrl: "http://127.0.0.1:3000",
      },
      {
        email: `${username}@example.com`,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        remoteIp: "10.190.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db, clock }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ role, trustLevel })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId, role };
  }

  it("节点级 Moderator 越权、处置上级、Sink 抑制顶帖、禁言拦截与节点移动元数据不变量校验", async () => {
    const admin = await createAccount("t19_admin", "admin", 5);
    const nodeMod = await createAccount("t19_nodemod", "moderator", 4);
    const otherMod = await createAccount("t19_othermod", "moderator", 4);
    const member = await createAccount("t19_member", "member", 3);
    const replier = await createAccount("t19_replier", "member", 1);

    // 授权 nodeMod 仅可管理 t19-node-a 与 t19-trade-c，不可管理 t19-trade-b
    await assignNodeModerator(db, admin, {
      targetAccountPublicId: nodeMod.publicId,
      nodeSlug: "t19-node-a",
      reason: "任命节点 A 版主",
      now: clock.now(),
    });
    await assignNodeModerator(db, admin, {
      targetAccountPublicId: nodeMod.publicId,
      nodeSlug: "t19-trade-c",
      reason: "任命节点 C 版主",
      now: clock.now(),
    });

    const deps = makeDiscussionDeps();
    const tA1 = await createTopic(deps, {
      authorAccountId: member.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t19-node-a",
      title: "[T19] 节点A待下沉帖",
      bodyMarkdown: "内容 A1",
    });
    clock.advanceBy(60_000);
    const tA2 = await createTopic(deps, {
      authorAccountId: member.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t19-node-a",
      title: "[T19] 节点A正常帖",
      bodyMarkdown: "内容 A2",
    });
    const tB = await createTopic(deps, {
      authorAccountId: member.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t19-trade-b",
      title: "[T19] 节点B交易帖",
      bodyMarkdown: "内容 B",
      trade: {
        tradeKind: "sell",
        priceAmount: "888.00",
        currency: "CNY",
        contactInfo: "TG:@t19seller",
      },
    });

    // 1. 节点越权拦截：nodeMod 尝试处置或移入 t19-trade-b 均返回 403 MODERATOR_SCOPE_FORBIDDEN
    await expect(
      moderateTopicFlag(db, nodeMod, {
        topicPublicId: tB.publicId,
        action: "pin",
        reason: "越权置顶",
      })
    ).rejects.toMatchObject({ code: "MODERATOR_SCOPE_FORBIDDEN", status: 403 });

    await expect(
      moderateMoveTopicNode(db, nodeMod, {
        topicPublicId: tA1.publicId,
        targetNodeSlug: "t19-trade-b",
        reason: "越权跨节点移动",
      })
    ).rejects.toMatchObject({ code: "MODERATOR_SCOPE_FORBIDDEN", status: 403 });

    // 2. 严禁 Moderator 禁言 Admin 或其他 Moderator
    await expect(
      moderateMuteAccount(db, nodeMod, {
        targetAccountPublicId: admin.publicId,
        durationHours: 24,
        reason: "越权禁言管理员",
      })
    ).rejects.toMatchObject({ code: "CANNOT_MODERATE_PRIVILEGED_ROLE", status: 403 });

    await expect(
      moderateMuteAccount(db, nodeMod, {
        targetAccountPublicId: otherMod.publicId,
        durationHours: 24,
        reason: "越权禁言同级版主",
      })
    ).rejects.toMatchObject({ code: "CANNOT_MODERATE_PRIVILEGED_ROLE", status: 403 });

    // 3. Sink 下沉：tA1 下沉后即便有新回复，也绝不更新 lastActiveAt 顶回 tA2 之上
    await moderateTopicFlag(db, nodeMod, {
      topicPublicId: tA1.publicId,
      action: "sink",
      reason: "争吵引战帖下沉",
      now: clock.now(),
    });
    clock.advanceBy(30 * 60_000);
    const replyRes = await createReply(deps, {
      topicPublicId: tA1.publicId,
      authorAccountId: replier.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "尝试顶帖回复",
    });
    expect(replyRes.bumped).toBe(false);
    const feed = await listTopics(db, { sort: "active", nodeSlug: "t19-node-a" });
    expect(feed.items.map((i) => i.publicId)).toEqual([tA2.publicId, tA1.publicId]);

    // 4. Pin 置顶优先排序
    await moderateTopicFlag(db, nodeMod, {
      topicPublicId: tA1.publicId,
      action: "pin",
      reason: "临时置顶公告",
      now: clock.now(),
    });
    const pinnedFeed = await listTopics(db, { sort: "active", nodeSlug: "t19-node-a" });
    expect(pinnedFeed.items[0]?.publicId).toBe(tA1.publicId);

    // 5. 举报流转
    const rep = await createReport(db, {
      reporterAccountId: replier.accountId,
      targetType: "topic",
      targetPublicId: tA2.publicId,
      reason: "疑似广告",
    });
    const modQueue = await listReports(db, nodeMod, { status: "pending" });
    expect(modQueue.map((r) => r.publicId)).toContain(rep.publicId);
    await resolveReport(db, nodeMod, {
      reportPublicId: rep.publicId,
      resolutionStatus: "resolved",
      note: "已核实处理",
      now: clock.now(),
    });

    // 6. 节点移动不变量：普通 Topic 移入交易 Node 绝不变为 Trade Topic；Trade Topic 移动保留交易元数据
    const movedNormal = await moderateMoveTopicNode(db, nodeMod, {
      topicPublicId: tA2.publicId,
      targetNodeSlug: "t19-trade-c",
      reason: "普通讨论归类调整",
      now: clock.now(),
    });
    expect(movedNormal.topicType).toBe("discussion");
    expect(
      (await getPublicTopicByPublicId(db, tA2.publicId, { trustLevel: 3 }))?.trade
    ).toBeNull();

    const movedTrade = await moderateMoveTopicNode(db, admin, {
      topicPublicId: tB.publicId,
      targetNodeSlug: "t19-trade-c",
      reason: "更换交易分区",
      now: clock.now(),
    });
    expect(movedTrade.topicType).toBe("trade");
    const tradeAfterMove = await getPublicTopicByPublicId(db, tB.publicId, {
      trustLevel: 3,
    });
    expect(tradeAfterMove?.trade?.priceAmount).toBe("888.00");
    expect(tradeAfterMove?.trade?.contact.contactInfo).toBe("TG:@t19seller");

    // 7. 禁言拦截发帖与回复，解禁后恢复
    await moderateMuteAccount(db, nodeMod, {
      targetAccountPublicId: member.publicId,
      durationHours: 12,
      reason: "刷屏禁言 12 小时",
      now: clock.now(),
    });
    await expect(
      createTopic(deps, {
        authorAccountId: member.accountId,
        authorTrustLevel: 3,
        nodeSlug: "t19-node-a",
        title: "[T19] 禁言期发帖",
        bodyMarkdown: "应失败",
      })
    ).rejects.toMatchObject({ code: "ACCOUNT_MUTED", status: 403 });

    await moderateMuteAccount(db, nodeMod, {
      targetAccountPublicId: member.publicId,
      durationHours: 0,
      reason: "提前解除禁言",
      now: clock.now(),
    });
    await expect(
      createTopic(deps, {
        authorAccountId: member.accountId,
        authorTrustLevel: 3,
        nodeSlug: "t19-node-a",
        title: "[T19] 解禁后恢复发帖",
        bodyMarkdown: "成功发布",
      })
    ).resolves.toMatchObject({ title: "[T19] 解禁后恢复发帖" });

    // 8. 验证审计日志写入完整（按 action 筛选以避免 FakeClock 早于其他并行测试时间导致被 ORDER BY created_at DESC 挤出前 30 条）
    const [sinkLogs, moveLogs, muteLogs, resolvedLogs] = await Promise.all([
      listModerationLogs(db, admin, { action: "topic_sink", limit: 30 }),
      listModerationLogs(db, admin, { action: "topic_move_node", limit: 30 }),
      listModerationLogs(db, admin, { action: "account_mute", limit: 30 }),
      listModerationLogs(db, admin, { action: "report_resolved", limit: 30 }),
    ]);
    expect(sinkLogs.some((l) => l.action === "topic_sink")).toBe(true);
    expect(moveLogs.some((l) => l.action === "topic_move_node")).toBe(true);
    expect(muteLogs.some((l) => l.action === "account_mute")).toBe(true);
    expect(resolvedLogs.some((l) => l.action === "report_resolved")).toBe(true);
  });
});
