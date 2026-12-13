import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createReply,
  createTopic,
  getPublicTopicByPublicId,
  transitionTradeStatusByAuthor,
  transitionTradeStatusByGovernance,
  type DiscussionDeps,
} from "@/modules/discussion";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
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

describe("T16 Trade Topic TL3+ 准入、五态状态机与联系方式隐私保护集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-10-01T00:00:00.000Z"));

  const makeDeps = (): DiscussionDeps => ({
    db,
    redis,
    clock,
    appUrl: "http://127.0.0.1:3000",
    mediaPublicBaseUrl: "https://cdn.hellopit.invalid",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-10-01T00:00:00.000Z"));
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 't16-%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[T16]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't16_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 't16-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 't16-%'");
    const keys = [
      ...(await redis.keys("*10.160.*")),
      ...(await redis.keys("*t16_*")),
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
      tabs: [{ slug: "t16-tab", name: "T16频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "t16-tab",
          slug: "t16-trade-node",
          name: "T16二手交易",
          isTradeEnabled: true,
          sortOrder: 1,
        },
        {
          tabSlug: "t16-tab",
          slug: "t16-normal-node",
          name: "T16普通讨论",
          isTradeEnabled: false,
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

  async function createVerifiedMember(username: string, trustLevel: number) {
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
        remoteIp: "10.160.0.1",
      }
    );
    const mail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    await verifyEmailWithToken({ db, clock }, { token: extractToken(mail.text) });
    const rows = await db
      .update(accounts)
      .set({ trustLevel })
      .where(eq(accounts.publicId, reg.user.publicId))
      .returning({ id: accounts.id });
    return { accountId: rows[0]!.id, publicId: reg.user.publicId };
  }

  it("TL0–TL2 发布 Trade Topic 返回 403；TL3+ 可发布且状态流转与重激活留痕不顶帖", async () => {
    const tl2User = await createVerifiedMember("t16_tl2", 2);
    const tl3Seller = await createVerifiedMember("t16_tl3", 3);
    const modUser = await createVerifiedMember("t16_mod", 5);
    const buyerTl0 = await createVerifiedMember("t16_tl0", 0);
    const deps = makeDeps();

    // TL2 被拒绝
    await expect(
      createTopic(deps, {
        authorAccountId: tl2User.accountId,
        authorTrustLevel: 2,
        nodeSlug: "t16-trade-node",
        title: "[T16] TL2 尝试发交易",
        bodyMarkdown: "说明",
        trade: { tradeKind: "sell", isNegotiable: true },
      })
    ).rejects.toMatchObject({ code: "TRADE_TL3_REQUIRED", status: 403 });

    // 非交易 Node 被拒绝
    await expect(
      createTopic(deps, {
        authorAccountId: tl3Seller.accountId,
        authorTrustLevel: 3,
        nodeSlug: "t16-normal-node",
        title: "[T16] 普通节点发交易",
        bodyMarkdown: "说明",
        trade: { tradeKind: "sell", isNegotiable: true },
      })
    ).rejects.toMatchObject({ code: "NODE_NOT_TRADE_ENABLED", status: 400 });

    // TL3+ 正常发布（含 TL1+ 可见联系方式）
    const created = await createTopic(deps, {
      authorAccountId: tl3Seller.accountId,
      authorTrustLevel: 3,
      nodeSlug: "t16-trade-node",
      title: "[T16] 出售 Mac mini M4",
      bodyMarkdown: "箱说齐全，本地自提优先。",
      trade: {
        tradeKind: "sell",
        priceAmount: "3600.00",
        currency: "CNY",
        contactInfo: "TG:@t16_private_seller",
        contactVisibility: "tl1",
      },
    });
    expect(created.topicType).toBe("trade");
    expect(created.trade?.tradeStatus).toBe("Active");

    // 联系方式权限矩阵校验
    expect((await getPublicTopicByPublicId(db, created.publicId, null))?.trade?.contact).toEqual({
      hasContact: true,
      contactVisible: false,
      contactInfo: null,
      requiredVisibility: "tl1",
    });
    expect(
      (await getPublicTopicByPublicId(db, created.publicId, { trustLevel: 0 }))?.trade?.contact
        .contactInfo
    ).toBeNull();
    expect(
      (await getPublicTopicByPublicId(db, created.publicId, { trustLevel: 1 }))?.trade?.contact
        .contactInfo
    ).toBe("TG:@t16_private_seller");

    // 推进时钟后作者切换 Completed 与重激活 Active，均绝不顶帖
    const initialLastActive = created.lastActiveAt;
    clock.advanceBy(3600 * 1000);
    await transitionTradeStatusByAuthor(db, {
      topicPublicId: created.publicId,
      actorAccountId: tl3Seller.accountId,
      targetStatus: "Completed",
      now: clock.now(),
    });
    clock.advanceBy(3600 * 1000);
    await transitionTradeStatusByAuthor(db, {
      topicPublicId: created.publicId,
      actorAccountId: tl3Seller.accountId,
      targetStatus: "Active",
      now: clock.now(),
    });

    const afterAuthorCycles = await getPublicTopicByPublicId(db, created.publicId, {
      trustLevel: 3,
    });
    expect(afterAuthorCycles?.lastActiveAt).toBe(initialLastActive);
    expect(afterAuthorCycles?.trade?.statusHistory.map((h) => h.toStatus)).toEqual([
      "Active",
      "Completed",
      "Active",
    ]);

    // 治理冻结 Disputed：自动锁定回复，且作者无法修改状态
    await transitionTradeStatusByGovernance(db, {
      topicPublicId: created.publicId,
      actorAccountId: modUser.accountId,
      actorRole: "moderator",
      targetStatus: "Disputed",
      reason: "买家投诉未发货",
      now: clock.now(),
    });

    await expect(
      transitionTradeStatusByAuthor(db, {
        topicPublicId: created.publicId,
        actorAccountId: tl3Seller.accountId,
        targetStatus: "Closed",
      })
    ).rejects.toMatchObject({ code: "TRADE_DISPUTED_LOCKED", status: 403 });

    await expect(
      createReply(deps, {
        topicPublicId: created.publicId,
        authorAccountId: buyerTl0.accountId,
        authorTrustLevel: 0,
        bodyMarkdown: "争议冻结期间尝试回复",
      })
    ).rejects.toMatchObject({ code: "TOPIC_LOCKED", status: 403 });
  });
});
