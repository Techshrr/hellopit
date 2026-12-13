import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTopic,
  listTopics,
  type DiscussionDeps,
} from "@/modules/discussion";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import { listMediaAssetsByPublicIds, uploadImageAsset } from "@/modules/media";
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

describe("T09 Discussion 发布、TL0 门禁、三排序、无 N+1 与 T08 上传联调集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const storageAdapter = new FakeObjectStorageAdapter("https://cdn.hellopit.invalid");
  const clock = new FakeClock(new Date("2026-04-01T10:00:00.000Z"));

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
    tl0TopicLimitPerWindow: 2,
    tl0TopicWindowSeconds: 3600,
    tl0AllowExternalLinks: false,
  });

  async function cleanup() {
    mailAdapter.clear();
    storageAdapter.clear();
    clock.setNow(new Date("2026-04-01T10:00:00.000Z"));
    await pool.query("DELETE FROM topics WHERE title LIKE '[T09]%'");
    await pool.query(
      "DELETE FROM media_assets WHERE uploader_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't09_%')"
    );
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't09_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't09-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't09-%'");
    const keys = [
      ...(await redis.keys("*10.90.*")),
      ...(await redis.keys("*t09_*")),
      ...(await redis.keys("rl:discussion:*")),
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
      tabs: [{ slug: "t09-tech", name: "T09技术", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t09-tech", slug: "t09-node-a", name: "T09节点A", sortOrder: 1 },
        { tabSlug: "t09-tech", slug: "t09-node-b", name: "T09节点B", sortOrder: 2 },
      ],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function createVerifiedUser(username: string, trustLevel: number) {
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
        turnstileToken: "ok-token",
        remoteIp: "10.90.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ trustLevel })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId };
  }

  it("TL0 应受外链与频次限制；T08 上传图片嵌入 Topic 后应自动绑定为 referenced", async () => {
    const tl0User = await createVerifiedUser("t09_tl0_u", 0);
    const deps = makeDiscussionDeps();

    // TL0 发布包含第三方外链的正文 -> 403 TL0_EXTERNAL_LINK_RESTRICTED
    await expect(
      createTopic(deps, {
        authorAccountId: tl0User.accountId,
        authorTrustLevel: 0,
        nodeSlug: "t09-node-a",
        title: "[T09] TL0 外链拦截测试",
        bodyMarkdown: "请看这里 [外链](https://external-spam.example)",
      })
    ).rejects.toMatchObject({ code: "TL0_EXTERNAL_LINK_RESTRICTED", status: 403 });

    // T08 上传真实图片，并由 TL0 嵌入到 Topic 中（隔离 CDN 域不触发第三方外链拦截）
    const pngBuf = await sharp({
      create: { width: 24, height: 24, channels: 3, background: { r: 20, g: 160, b: 90 } },
    })
      .png()
      .toBuffer();

    const asset = await uploadImageAsset(
      {
        db,
        redis,
        objectStorageAdapter: storageAdapter,
        clock,
      },
      {
        uploaderAccountId: tl0User.accountId,
        buffer: pngBuf,
        remoteIp: "10.90.0.2",
      }
    );
    expect(asset.status).toBe("unreferenced");

    const t1 = await createTopic(deps, {
      authorAccountId: tl0User.accountId,
      authorTrustLevel: 0,
      nodeSlug: "t09-node-a",
      title: "[T09] 带图片的首帖",
      bodyMarkdown: `展示实拍图：\n\n![实拍](${asset.url})`,
      mediaAssetPublicIds: [asset.publicId],
    });
    expect(t1.publicId).toHaveLength(12);
    expect(t1.bodyHtml).toContain(asset.url);

    const mediaAfter = await listMediaAssetsByPublicIds(db, [asset.publicId]);
    expect(mediaAfter[0]?.status).toBe("referenced");

    // TL0 第 2 帖通过，第 3 帖触发速率上限 429 TL0_POST_RATE_LIMITED
    await createTopic(deps, {
      authorAccountId: tl0User.accountId,
      authorTrustLevel: 0,
      nodeSlug: "t09-node-a",
      title: "[T09] TL0 第二帖",
      bodyMarkdown: "纯文字技术交流",
    });

    await expect(
      createTopic(deps, {
        authorAccountId: tl0User.accountId,
        authorTrustLevel: 0,
        nodeSlug: "t09-node-a",
        title: "[T09] TL0 超限第三帖",
        bodyMarkdown: "触发频次限制",
      })
    ).rejects.toMatchObject({ code: "TL0_POST_RATE_LIMITED", status: 429 });
  });

  it("三排序（active / latest / hot）应返回正确次序，且批量查询无 N+1", async () => {
    const u1 = await createVerifiedUser("t09_author_1", 2);
    const u2 = await createVerifiedUser("t09_author_2", 2);
    const deps = makeDiscussionDeps();

    // T_OLD: 创建较早但近期非常活跃且高赞高回复
    clock.setNow(new Date("2026-04-01T01:00:00.000Z"));
    const tOldHot = await createTopic(deps, {
      authorAccountId: u1.accountId,
      authorTrustLevel: 2,
      nodeSlug: "t09-node-a",
      title: "[T09] 较早但高热主题",
      bodyMarkdown: "内容 A [外链](https://docs.example.com)",
    });

    // T_NEW: 最新创建但 0 回复 0 赞
    clock.setNow(new Date("2026-04-01T05:00:00.000Z"));
    const tLatest = await createTopic(deps, {
      authorAccountId: u2.accountId,
      authorTrustLevel: 2,
      nodeSlug: "t09-node-b",
      title: "[T09] 最新发布主题",
      bodyMarkdown: "内容 B",
    });

    // T_MID_ACTIVE: 中间创建但最后活跃时间最新
    clock.setNow(new Date("2026-04-01T03:00:00.000Z"));
    const tMostActive = await createTopic(deps, {
      authorAccountId: u1.accountId,
      authorTrustLevel: 2,
      nodeSlug: "t09-node-a",
      title: "[T09] 最新活跃主题",
      bodyMarkdown: "内容 C",
    });

    await pool.query(
      "UPDATE topics SET reply_count = 30, upvote_count = 20 WHERE public_id = $1",
      [tOldHot.publicId]
    );
    await pool.query(
      "UPDATE topics SET last_active_at = '2026-04-01T09:00:00.000Z' WHERE public_id = $1",
      [tMostActive.publicId]
    );

    const activeFeed = await listTopics(db, { sort: "active", tabSlug: "t09-tech" });
    expect(activeFeed.items[0]?.publicId).toBe(tMostActive.publicId);

    const latestFeed = await listTopics(db, { sort: "latest", tabSlug: "t09-tech" });
    expect(latestFeed.items[0]?.publicId).toBe(tLatest.publicId);

    const hotFeed = await listTopics(db, { sort: "hot", tabSlug: "t09-tech" });
    expect(hotFeed.items[0]?.publicId).toBe(tOldHot.publicId);

    // 断言 listTopics 执行 SQL 次数恒为常数（<= 4 次，绝不随条数线性增长 N+1）
    let queryCount = 0;
    const origQuery = pool.query.bind(pool);
    const spyPool = pool as unknown as { query: typeof pool.query };
    const savedQuery = spyPool.query;
    spyPool.query = ((...args: Parameters<typeof pool.query>) => {
      queryCount += 1;
      return origQuery(...args);
    }) as typeof pool.query;

    try {
      const checked = await listTopics(db, { sort: "active", tabSlug: "t09-tech" });
      expect(checked.items.length).toBe(3);
      expect(queryCount).toBeLessThanOrEqual(4);
    } finally {
      spyPool.query = savedQuery;
    }
  });
});
