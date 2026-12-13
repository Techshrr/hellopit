import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createReply,
  createTopic,
  getReplyByFloor,
  listTopicReplies,
  resolveFloorPage,
  type DiscussionDeps,
} from "@/modules/discussion";
import {
  changeUsername,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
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

describe("T10 并发原子楼层、连续自顶冷却与引用解析真实 PG/Redis 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-05-01T00:00:00.000Z"));

  const makeDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
    replySelfBumpCooldownMinutes: 10,
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-05-01T00:00:00.000Z"));
    await pool.query("DELETE FROM topics WHERE title LIKE '[T10]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't10_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't10-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't10-%'");
    const keys = [
      ...(await redis.keys("*10.100.*")),
      ...(await redis.keys("*t10_*")),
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
      tabs: [{ slug: "t10-tab", name: "T10频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t10-tab", slug: "t10-node", name: "T10节点", sortOrder: 1 }],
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
        turnstileToken: "ok-token",
        remoteIp: "10.100.0.1",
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

  it("20 个并发回复同时写入同一 Topic 应严格从 #1 单调连续递增无重复无死锁", async () => {
    const u1 = await createVerifiedMember("t10_conc_u1");
    const u2 = await createVerifiedMember("t10_conc_u2");
    const deps = makeDeps();

    const topic = await createTopic(deps, {
      authorAccountId: u1.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t10-node",
      title: "[T10] 高并发楼层压测主题",
      bodyMarkdown: "测试主题正文",
    });

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        createReply(deps, {
          topicPublicId: topic.publicId,
          authorAccountId: i % 2 === 0 ? u2.accountId : u1.accountId,
          authorTrustLevel: 1,
          bodyMarkdown: `并发楼层消息 ${i + 1}`,
        })
      )
    );

    const floors = results.map((r) => r.reply.floor).sort((a, b) => a - b);
    expect(floors).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    expect(resolveFloorPage(1, 7)).toBe(1);
    expect(resolveFloorPage(8, 7)).toBe(2);
    expect(resolveFloorPage(15, 7)).toBe(3);

    const page2 = await listTopicReplies(db, {
      topicPublicId: topic.publicId,
      page: 2,
      pageSize: 7,
    });
    expect(page2.totalFloors).toBe(20);
    expect(page2.totalPages).toBe(3);
    expect(page2.items.map((r) => r.floor)).toEqual([8, 9, 10, 11, 12, 13, 14]);
  });

  it("应遵守连续自顶冷却限制、支持历史别名 @提及与 #楼层 解析，并拦截锁定主题回复", async () => {
    const u1 = await createVerifiedMember("t10_oldname");
    const u2 = await createVerifiedMember("t10_replier");
    const deps = makeDeps();

    // u1 改名为 t10_newname，保留 t10_oldname 历史别名
    await changeUsername({ db, clock }, { accountId: u1.accountId, newUsername: "t10_newname" });

    const topic = await createTopic(deps, {
      authorAccountId: u1.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t10-node",
      title: "[T10] 自顶冷却与提及主题",
      bodyMarkdown: "开贴讨论",
    });
    const t0Iso = topic.lastActiveAt;

    // 2 分钟内作者 u1 自己回复 -> 命中自顶冷却，不更新 lastActiveAt
    clock.advanceBy(2 * 60 * 1000);
    const selfReply = await createReply(deps, {
      topicPublicId: topic.publicId,
      authorAccountId: u1.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "作者补充一下，顺便提 @t10_oldname 和 `#1` 代码里的 @ignored_code",
    });
    expect(selfReply.bumped).toBe(false);
    expect(selfReply.reply.floor).toBe(1);
    // 历史别名应被解析到规范 /u/t10_newname，而反引号代码里的内容不被替换
    expect(selfReply.reply.bodyHtml).toContain('href="/u/t10_newname"');
    expect(selfReply.reply.bodyHtml).not.toContain('data-mention-username="ignored_code"');

    const rowAfterSelf = await pool.query<{ last_active_at: Date }>(
      "SELECT last_active_at FROM topics WHERE public_id = $1",
      [topic.publicId]
    );
    expect(rowAfterSelf.rows[0]!.last_active_at.toISOString()).toBe(t0Iso);

    // 他人 u2 回复 -> 正常顶帖并可使用 #1 引用
    clock.advanceBy(1 * 60 * 1000);
    const otherReply = await createReply(deps, {
      topicPublicId: topic.publicId,
      authorAccountId: u2.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "赞同 #1 的观点 @t10_newname",
    });
    expect(otherReply.bumped).toBe(true);
    expect(otherReply.reply.bodyHtml).toContain('data-floor-ref="1"');

    const floor1Preview = await getReplyByFloor(db, {
      topicPublicId: topic.publicId,
      floor: 1,
    });
    expect(floor1Preview?.floor).toBe(1);

    // 锁定后禁止新增回复
    await pool.query("UPDATE topics SET is_locked = true WHERE public_id = $1", [topic.publicId]);
    await expect(
      createReply(deps, {
        topicPublicId: topic.publicId,
        authorAccountId: u2.accountId,
        authorTrustLevel: 1,
        bodyMarkdown: "锁定后测试回复",
      })
    ).rejects.toMatchObject({ code: "TOPIC_LOCKED", status: 403 });
  });
});
