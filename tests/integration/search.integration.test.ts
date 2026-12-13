import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createAppend,
  createReply,
  createTopic,
  editReply,
  editTopic,
  withdrawReply,
  withdrawTopic,
  type DiscussionDeps,
} from "@/modules/discussion";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import { accounts } from "@/modules/identity/schema";
import {
  PostgresSearchAdapter,
  searchPublicContent,
  syncTopicSearchDocument,
} from "@/modules/search";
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

describe("T15 PostgreSQL 站内搜索与安全过滤真实 PG/Redis 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-09-01T00:00:00.000Z"));

  const makeDiscussionDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-09-01T00:00:00.000Z"));
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 't15-%' OR topic_public_id = 't15trade0001'");
    await pool.query(
      "DELETE FROM appends WHERE target_id IN (SELECT id FROM topics WHERE title LIKE '[T15]%')"
    );
    await pool.query(
      "DELETE FROM appends WHERE target_id IN (SELECT r.id FROM replies r INNER JOIN topics t ON r.topic_id = t.id WHERE t.title LIKE '[T15]%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[T15]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't15_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't15-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't15-%'");
    const keys = [
      ...(await redis.keys("*10.150.*")),
      ...(await redis.keys("*t15_*")),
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
      tabs: [{ slug: "t15-tab", name: "T15频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "t15-tab", slug: "t15-node-a", name: "T15节点A", sortOrder: 1 },
        { tabSlug: "t15-tab", slug: "t15-node-b", name: "T15节点B", sortOrder: 2 },
      ],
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
        clock,
        appUrl: "http://127.0.0.1:3000",
      },
      {
        email: `${username}@example.com`,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        remoteIp: "10.150.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db, clock }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ trustLevel: 1 })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId };
  }

  it("应命中中英文 Topic/Reply/Append、支持 Node/作者过滤并在编辑与撤回后实时更新或剔除", async () => {
    const alice = await createVerifiedMember("t15_alice");
    const bob = await createVerifiedMember("t15_bob");
    const deps = makeDiscussionDeps();

    const topicA = await createTopic(deps, {
      authorAccountId: alice.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t15-node-a",
      title: "[T15] Kubernetes 边缘节点优化指南",
      bodyMarkdown: "讨论 Cilium eBPF 网络调优实践。",
    });

    const topicB = await createTopic(deps, {
      authorAccountId: bob.accountId,
      authorTrustLevel: 1,
      nodeSlug: "t15-node-b",
      title: "[T15] PostgreSQL 索引原理",
      bodyMarkdown: "关于 GIN 与 B-Tree 性能对比。",
    });

    // 追加 Append 到 topicA，确认追加内容也可被搜索
    await createAppend(deps, {
      targetType: "topic",
      targetPublicId: topicA.publicId,
      actorAccountId: alice.accountId,
      actorTrustLevel: 1,
      bodyMarkdown: "补充说明：生产环境建议升级内核至 6.6。",
    });

    // 回复到 topicA
    const reply = await createReply(deps, {
      topicPublicId: topicA.publicId,
      authorAccountId: bob.accountId,
      authorTrustLevel: 1,
      bodyMarkdown: "推荐结合 WireGuard 加密隧道使用。",
    });

    // 1. 中文子串检索命中正文与 Append
    const chineseRes = await searchPublicContent({ db }, { q: "边缘节点" });
    expect(chineseRes.items.map((i) => i.docPublicId)).toContain(topicA.publicId);

    const appendRes = await searchPublicContent({ db }, { q: "内核至 6.6" });
    expect(appendRes.items.map((i) => i.docPublicId)).toEqual([topicA.publicId]);

    // 2. 英文词检索命中 Reply，且返回正确 floor
    const replyRes = await searchPublicContent({ db }, { q: "WireGuard" });
    expect(replyRes.items[0]).toMatchObject({
      docType: "reply",
      docPublicId: reply.reply.publicId,
      topicPublicId: topicA.publicId,
      floor: 1,
    });

    // 3. Node + 作者组合筛选
    const filtered = await searchPublicContent(
      { db },
      { q: "索引", nodeSlug: "t15-node-b", author: "t15_bob" }
    );
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]?.docPublicId).toBe(topicB.publicId);

    // 4. 编辑 Reply 后旧词消失、新词生效；撤回 Reply 后立即可见剔除
    await editReply(deps, {
      replyPublicId: reply.reply.publicId,
      actorAccountId: bob.accountId,
      actorTrustLevel: 1,
      bodyMarkdown: "改用 IPsec 传输加密。",
    });
    expect((await searchPublicContent({ db }, { q: "WireGuard" })).total).toBe(0);
    expect((await searchPublicContent({ db }, { q: "IPsec" })).total).toBe(1);

    await withdrawReply(deps, {
      replyPublicId: reply.reply.publicId,
      actorAccountId: bob.accountId,
    });
    expect((await searchPublicContent({ db }, { q: "IPsec" })).total).toBe(0);

    // 5. 编辑未回复 Topic 后立即更新搜索；撤回 Topic 后彻底剔除
    await editTopic(deps, {
      topicPublicId: topicB.publicId,
      actorAccountId: bob.accountId,
      actorTrustLevel: 1,
      title: "[T15] PostgreSQL BRIN 索引实践",
      bodyMarkdown: "更新为 BRIN 时序索引总结。",
    });
    expect((await searchPublicContent({ db }, { q: "BRIN" })).total).toBe(1);

    await withdrawTopic(deps, {
      topicPublicId: topicB.publicId,
      actorAccountId: bob.accountId,
    });
    expect((await searchPublicContent({ db }, { q: "BRIN" })).total).toBe(0);
  });

  it("应校验 tsConfig 合法性并支持预留的 Trade 类型与状态过滤扩展点", async () => {
    expect(() => new PostgresSearchAdapter(db, "simple; DROP TABLE topics")).toThrow();

    await syncTopicSearchDocument(
      { db },
      {
        topicPublicId: "t15trade0001",
        nodeSlug: "t15-node-a",
        authorUsernameLower: "t15_trader",
        authorDisplayName: "t15_trader",
        topicType: "trade",
        tradeStatus: "Active",
        title: "转让闲置服务器",
        bodyMarkdown: "配置详情见公开说明，不含联系方式。",
      }
    );

    const activeTrade = await searchPublicContent(
      { db },
      { q: "服务器", topicType: "trade", tradeStatus: "Active" }
    );
    expect(activeTrade.items.map((i) => i.topicPublicId)).toEqual(["t15trade0001"]);

    const completedTrade = await searchPublicContent(
      { db },
      { q: "服务器", topicType: "trade", tradeStatus: "Completed" }
    );
    expect(completedTrade.total).toBe(0);
  });
});
