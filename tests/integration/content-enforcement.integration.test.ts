import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createAppend,
  createReply,
  createTopic,
  getPublicTopicByPublicId,
  listTopicReplies,
  type DiscussionDeps,
} from "@/modules/discussion";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { uploadImageAsset } from "@/modules/media";
import {
  legalPurgeContent,
  listModerationLogs,
  moderateFreezeTradeDispute,
  moderateHideReply,
  moderateHideTopic,
  moderateResolveTradeDispute,
} from "@/modules/moderation";
import { notifications } from "@/modules/notification/schema";
import { searchPublicContent } from "@/modules/search";
import { seedTaxonomy } from "@/modules/taxonomy";
import {
  FakeMailAdapter,
  FakeObjectStorageAdapter,
  FakeTurnstileAdapter,
} from "@/shared/adapters";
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

describe("T20 Content Enforcement 隐藏404、楼层占位、全载体物理清除与争议冻结测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const storageAdapter = new FakeObjectStorageAdapter("https://cdn.hellopit.invalid");
  const clock = new FakeClock(new Date("2026-11-10T00:00:00.000Z"));

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    storageAdapter.clear();
    clock.setNow(new Date("2026-11-10T00:00:00.000Z"));
    await pool.query(
      "DELETE FROM purge_tombstones WHERE purged_by_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't20_%')"
    );
    await pool.query(
      "DELETE FROM moderation_logs WHERE actor_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't20_%')"
    );
    await pool.query(
      "DELETE FROM outbox_events WHERE payload->>'topicPublicId' IN (SELECT public_id FROM topics WHERE node_id IN (SELECT id FROM nodes WHERE slug LIKE 't20-%'))"
    );
    await pool.query(
      "DELETE FROM notifications WHERE recipient_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't20_%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 't20-%'");
    await pool.query(
      "DELETE FROM media_assets WHERE uploader_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't20_%')"
    );
    await pool.query(
      "DELETE FROM topics WHERE node_id IN (SELECT id FROM nodes WHERE slug LIKE 't20-%')"
    );
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't20_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't20-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't20-%'");
    const keys = [
      ...(await redis.keys("*10.200.*")),
      ...(await redis.keys("*t20_*")),
      ...(await redis.keys("hp:cache:topic:*")),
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
      tabs: [{ slug: "t20-tab", name: "T20频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t20-tab", slug: "t20-node", name: "T20讨论区", sortOrder: 1 },
        {
          tabSlug: "t20-tab",
          slug: "t20-trade",
          name: "T20交易区",
          isTradeEnabled: true,
          sortOrder: 2,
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
        remoteIp: "10.200.0.1",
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

  it("普通隐藏对无权用户 404 且作者/管理员可见；Reply 隐藏保持楼层不漂移；Disputed 禁隐藏但可解除", async () => {
    const mod = await createAccount("t20_mod", "moderator", 4);
    const author = await createAccount("t20_author", "member", 3);
    const other = await createAccount("t20_other", "member", 1);
    const deps = makeDiscussionDeps();

    // 1. 普通 Topic 隐藏可见性矩阵
    const tHide = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t20-node",
      title: "[T20] 将被隐藏的违规贴",
      bodyMarkdown: "隐藏测试关键词 T20_HIDDEN_KW",
    });

    await moderateHideTopic(db, mod, {
      topicPublicId: tHide.publicId,
      reason: "违反版规",
    });

    expect(await getPublicTopicByPublicId(db, tHide.publicId, null)).toBeNull();
    expect(
      await getPublicTopicByPublicId(db, tHide.publicId, {
        accountId: other.accountId,
        role: "member",
        trustLevel: 1,
      })
    ).toBeNull();
    expect(
      (
        await getPublicTopicByPublicId(db, tHide.publicId, {
          accountId: author.accountId,
          role: "member",
          trustLevel: 3,
        })
      )?.status
    ).toBe("hidden");
    expect(
      (
        await getPublicTopicByPublicId(db, tHide.publicId, {
          accountId: mod.accountId,
          role: "moderator",
          trustLevel: 4,
        })
      )?.status
    ).toBe("hidden");
    expect((await searchPublicContent({ db }, { q: "T20_HIDDEN_KW" })).total).toBe(0);

    // 2. Reply 隐藏占位与楼层编号稳定 (#1/#2/#3)
    const tReplies = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t20-node",
      title: "[T20] 楼层占位验证帖",
      bodyMarkdown: "正文",
    });
    await createReply(deps, {
      topicPublicId: tReplies.publicId,
      authorAccountId: other.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "第一楼",
    });
    const r2 = await createReply(deps, {
      topicPublicId: tReplies.publicId,
      authorAccountId: other.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "第二楼违规内容 T20_REP_KW",
    });
    await createReply(deps, {
      topicPublicId: tReplies.publicId,
      authorAccountId: other.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "第三楼正常保留",
    });

    await moderateHideReply(db, mod, {
      replyPublicId: r2.reply.publicId,
      reason: "楼层违规隐藏",
    });
    expect((await searchPublicContent({ db }, { q: "T20_REP_KW" })).total).toBe(0);

    const floorPage = await listTopicReplies(db, { topicPublicId: tReplies.publicId });
    expect(floorPage.items.map((r) => ({ floor: r.floor, status: r.status }))).toEqual([
      { floor: 1, status: "active" },
      { floor: 2, status: "hidden" },
      { floor: 3, status: "active" },
    ]);
    expect(floorPage.items[1]?.bodyHtml).toContain("已被隐藏");

    // 3. Trade Topic Disputed 不可普通隐藏，普通用户尝试冻结/解除返回 403
    const tTrade = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t20-trade",
      title: "[T20] 争议交易测试",
      bodyMarkdown: "交易正文",
      trade: { tradeKind: "sell", priceAmount: "500.00", currency: "CNY" },
    });

    await expect(
      moderateFreezeTradeDispute(db, author, {
        topicPublicId: tTrade.publicId,
        reason: "作者越权冻结",
      })
    ).rejects.toMatchObject({ status: 403 });

    await moderateFreezeTradeDispute(db, mod, {
      topicPublicId: tTrade.publicId,
      reason: "核查买家纠纷",
    });

    await expect(
      moderateHideTopic(db, mod, {
        topicPublicId: tTrade.publicId,
        reason: "尝试隐藏争议贴",
      })
    ).rejects.toMatchObject({ code: "DISPUTED_TRADE_CANNOT_BE_HIDDEN", status: 409 });

    await expect(
      moderateResolveTradeDispute(db, author, {
        topicPublicId: tTrade.publicId,
        restoreStatus: "Active",
        reason: "作者越权解冻",
      })
    ).rejects.toMatchObject({ status: 403 });

    await moderateResolveTradeDispute(db, mod, {
      topicPublicId: tTrade.publicId,
      restoreStatus: "Closed",
      reason: "协商退款并关闭",
    });
    expect(
      (await getPublicTopicByPublicId(db, tTrade.publicId, null))?.trade?.tradeStatus
    ).toBe("Closed");
  });

  it("全载体法定物理清除应抹除 PG 原文/Append/联系方式、搜索索引、对象存储、Redis、Outbox 与通知且审计无原文泄露", async () => {
    const mod = await createAccount("t20_purge_mod", "moderator", 4);
    const author = await createAccount("t20_purge_author", "member", 3);
    const deps = makeDiscussionDeps();

    const pngBuf = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 40, b: 40 } },
    })
      .png()
      .toBuffer();

    const uploaded = await uploadImageAsset(
      {
        db,
        redis,
        objectStorageAdapter: storageAdapter,
        clock,
      },
      {
        uploaderAccountId: author.accountId,
        remoteIp: "10.200.0.2",
        buffer: pngBuf,
      }
    );

    const secretPii = "SENSITIVE_PII_TOKEN_8899";
    const tPurge = await createTopic(deps, {
      authorAccountId: author.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t20-trade",
      title: `[T20] 隐私泄露贴 ${secretPii}`,
      bodyMarkdown: `正文包含隐私 ${secretPii} ![img](${uploaded.url})`,
      mediaAssetPublicIds: [uploaded.publicId],
      trade: {
        tradeKind: "sell",
        priceAmount: "100.00",
        currency: "CNY",
        contactInfo: `CONTACT_${secretPii}`,
      },
    });
    await createAppend(deps, {
      targetType: "topic",
      targetPublicId: tPurge.publicId,
      actorAccountId: author.accountId,
      actorTrustLevel: 3,
      bodyMarkdown: `附言也含 ${secretPii}`,
    });

    const r1 = await createReply(deps, {
      topicPublicId: tPurge.publicId,
      authorAccountId: author.accountId,
      authorTrustLevel: 3,
      bodyMarkdown: `回复含 ${secretPii}`,
    });

    // 模拟已落盘通知与 Redis 缓存
    await db.insert(notifications).values({
      publicId: "t20notify001",
      recipientAccountId: mod.accountId,
      type: "reply",
      topicPublicId: tPurge.publicId,
      replyPublicId: r1.reply.publicId,
      floor: 1,
      title: `新回复 ${secretPii}`,
      excerpt: `摘要 ${secretPii}`,
    });
    await redis.set(`hp:cache:topic:${tPurge.publicId}`, secretPii);

    const purgeResult = await legalPurgeContent(
      { db, redis, objectStorageAdapter: storageAdapter },
      mod,
      {
        targetType: "topic",
        targetPublicId: tPurge.publicId,
        reasonCode: "LEGAL_PRIVACY_TAKEDOWN_01",
      }
    );

    expect(purgeResult.deletedMediaCount).toBe(1);
    expect(purgeResult.redactedNotificationCount).toBe(1);
    expect(purgeResult.redactedOutboxCount).toBeGreaterThanOrEqual(1);
    expect(storageAdapter.size()).toBe(0);
    expect(await redis.get(`hp:cache:topic:${tPurge.publicId}`)).toBeNull();
    expect((await searchPublicContent({ db }, { q: secretPii })).total).toBe(0);
    expect(
      await getPublicTopicByPublicId(db, tPurge.publicId, {
        accountId: mod.accountId,
        role: mod.role,
        trustLevel: 4,
      })
    ).toBeNull();

    // 核查 PG 底层记录中已没有任何敏感原文残余
    const rawCheck = await pool.query<{ title: string; body_markdown: string }>(
      "SELECT title, body_markdown FROM topics WHERE public_id = $1",
      [tPurge.publicId]
    );
    expect(rawCheck.rows[0]?.title).not.toContain(secretPii);
    expect(rawCheck.rows[0]?.body_markdown).toBe("");

    const tdCheck = await pool.query<{ contact_info: string | null }>(
      "SELECT contact_info FROM trade_details WHERE topic_id = (SELECT id FROM topics WHERE public_id = $1)",
      [tPurge.publicId]
    );
    expect(tdCheck.rows[0]?.contact_info).toBeNull();

    const notifyCheck = await pool.query<{ title: string; excerpt: string }>(
      "SELECT title, excerpt FROM notifications WHERE public_id = 't20notify001'"
    );
    expect(notifyCheck.rows[0]?.title).not.toContain(secretPii);
    expect(notifyCheck.rows[0]?.excerpt).toBe("");

    const outboxCheck = await pool.query<{ payload: unknown }>(
      "SELECT payload FROM outbox_events WHERE payload->>'targetPublicId' = $1 OR payload->>'topicPublicId' = $1",
      [tPurge.publicId]
    );
    expect(JSON.stringify(outboxCheck.rows)).not.toContain(secretPii);

    // 核查清除墓碑与 Moderation Log 存在且零敏感原文
    const tombstones = await pool.query<{ reason_code: string; backup_replay_policy: string }>(
      "SELECT reason_code, backup_replay_policy FROM purge_tombstones WHERE public_id = $1",
      [purgeResult.tombstonePublicId]
    );
    expect(tombstones.rows[0]).toEqual({
      reason_code: "LEGAL_PRIVACY_TAKEDOWN_01",
      backup_replay_policy: "rolling_backup_expiry_and_replay_purge",
    });

    const logs = await listModerationLogs(db, mod, { targetPublicId: tPurge.publicId });
    expect(logs.some((l) => l.action === "legal_purge_topic")).toBe(true);
    expect(JSON.stringify(logs)).not.toContain(secretPii);
  });
});
