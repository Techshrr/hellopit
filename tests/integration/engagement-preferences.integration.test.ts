import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTopic,
  getPublicTopicByPublicId,
  listTopics,
  type DiscussionDeps,
} from "@/modules/discussion";
import {
  getViewerTopicPreferences,
  listBookmarkedTopics,
  listIgnoredTopicIds,
  listIgnoredTopics,
  listTopicWatcherAccountIds,
  toggleBookmark,
  toggleIgnoreTopic,
  toggleWatch,
} from "@/modules/engagement";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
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

describe("T13 Bookmark 收藏、Watch 关注与个人 Ignore 忽略 Topic 真实 PG/Redis 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    await pool.query(
      "DELETE FROM bookmarks WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't13_%')"
    );
    await pool.query(
      "DELETE FROM watches WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't13_%')"
    );
    await pool.query(
      "DELETE FROM topic_ignores WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't13_%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[T13]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't13_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't13-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't13-%'");
    const keys = [
      ...(await redis.keys("*10.130.*")),
      ...(await redis.keys("*t13_*")),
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
      tabs: [{ slug: "t13-tab", name: "T13频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t13-tab", slug: "t13-node", name: "T13节点", sortOrder: 1 }],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createVerifiedMember(username: string) {
    const reg = await registerWithEmail(
      {
        db,
        redis,
        mailAdapter,
        turnstileAdapter,
        appUrl: "http://127.0.0.1:3000",
      },
      {
        email: `${username}@example.com`,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        remoteIp: "10.130.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ trustLevel: 1 })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId };
  }

  it("Bookmark 与 Watch 应支持幂等切换并批量装配收藏列表", async () => {
    const author = await createVerifiedMember("t13_author");
    const reader = await createVerifiedMember("t13_reader");

    const t1 = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t13-node",
      title: "[T13] 收藏测试帖一",
      bodyMarkdown: "正文一",
    });
    const t2 = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t13-node",
      title: "[T13] 收藏测试帖二",
      bodyMarkdown: "正文二",
    });

    expect(
      await toggleBookmark(db, { accountId: reader.accountId, topicPublicId: t1.publicId })
    ).toEqual({ bookmarked: true });
    expect(
      await toggleBookmark(db, { accountId: reader.accountId, topicPublicId: t2.publicId })
    ).toEqual({ bookmarked: true });
    expect(
      await toggleWatch(db, { accountId: reader.accountId, topicPublicId: t1.publicId })
    ).toEqual({ watched: true });

    const prefs = await getViewerTopicPreferences(db, reader.accountId, t1.publicId);
    expect(prefs).toEqual({ bookmarked: true, watched: true, ignored: false });

    const bookmarkedList = await listBookmarkedTopics(db, reader.accountId);
    expect(bookmarkedList.map((item) => item.publicId)).toEqual([
      t2.publicId,
      t1.publicId,
    ]);

    const t1Feed = await listTopics(db, { nodeSlug: "t13-node" });
    expect(t1Feed.items.length).toBeGreaterThanOrEqual(2);

    // 取消收藏与取消关注
    expect(
      await toggleBookmark(db, { accountId: reader.accountId, topicPublicId: t1.publicId })
    ).toEqual({ bookmarked: false });
    expect(
      await toggleWatch(db, { accountId: reader.accountId, topicPublicId: t1.publicId })
    ).toEqual({ watched: false });

    expect((await listBookmarkedTopics(db, reader.accountId)).map((i) => i.publicId)).toEqual([
      t2.publicId,
    ]);

    // 查询 Watch 订阅者（供通知模块消费）
    await toggleWatch(db, { accountId: reader.accountId, topicPublicId: t2.publicId });
    const t2Meta = await pool.query<{ id: number }>(
      "SELECT id FROM topics WHERE public_id = $1",
      [t2.publicId]
    );
    const watchers = await listTopicWatcherAccountIds(db, t2Meta.rows[0]!.id);
    expect(watchers).toEqual([reader.accountId]);
  });

  it("个人 Ignore 仅隔离本人信息流，不影响他人与直达 URL 且可随时恢复", async () => {
    const author = await createVerifiedMember("t13_ig_author");
    const viewerA = await createVerifiedMember("t13_ig_a");
    const viewerB = await createVerifiedMember("t13_ig_b");

    const tHiddenForA = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t13-node",
      title: "[T13] 将被 A 忽略的主题",
      bodyMarkdown: "测试忽略过滤",
    });
    const tVisible = await createTopic(makeDiscussionDeps(), {
      authorAccountId: author.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t13-node",
      title: "[T13] 保持可见的主题",
      bodyMarkdown: "测试可见性",
    });

    expect(
      await toggleIgnoreTopic(db, {
        accountId: viewerA.accountId,
        topicPublicId: tHiddenForA.publicId,
      })
    ).toEqual({ ignored: true });

    // A 的列表排除被忽略主题，但不影响另一篇（同一作者发布，验证非 Member 屏蔽）
    const aIgnoredIds = await listIgnoredTopicIds(db, viewerA.accountId);
    const aFeed = await listTopics(db, {
      nodeSlug: "t13-node",
      excludeTopicIds: aIgnoredIds,
    });
    expect(aFeed.items.map((i) => i.publicId)).toEqual([tVisible.publicId]);

    // B 与匿名访客信息流仍能看到两篇主题
    const bIgnoredIds = await listIgnoredTopicIds(db, viewerB.accountId);
    expect(bIgnoredIds).toEqual([]);
    const bFeed = await listTopics(db, {
      nodeSlug: "t13-node",
      excludeTopicIds: bIgnoredIds,
    });
    expect(bFeed.items.map((i) => i.publicId)).toContain(tHiddenForA.publicId);

    // 直接访问 URL 仍然可达
    expect((await getPublicTopicByPublicId(db, tHiddenForA.publicId))?.publicId).toBe(
      tHiddenForA.publicId
    );
    expect((await listIgnoredTopics(db, viewerA.accountId)).map((i) => i.publicId)).toEqual([
      tHiddenForA.publicId,
    ]);

    // A 取消忽略后立即恢复出现在信息流中
    expect(
      await toggleIgnoreTopic(db, {
        accountId: viewerA.accountId,
        topicPublicId: tHiddenForA.publicId,
      })
    ).toEqual({ ignored: false });
    const restoredFeed = await listTopics(db, {
      nodeSlug: "t13-node",
      excludeTopicIds: await listIgnoredTopicIds(db, viewerA.accountId),
    });
    expect(restoredFeed.items.map((i) => i.publicId)).toContain(tHiddenForA.publicId);
  });
});
