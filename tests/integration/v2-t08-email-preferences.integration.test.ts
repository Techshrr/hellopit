import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTopic } from "@/modules/discussion";
import { toggleWatch } from "@/modules/engagement";
import { registerWithEmail, verifyEmailWithToken } from "@/modules/identity";
import {
  applyUnsubscribeToken,
  clearEmailSuppression,
  deliverOutboxEmailJob,
  getOrCreateEmailPreferences,
  handleReplyCreatedNotification,
  handleUpvoteNotification,
  inspectUnsubscribeTokenReadOnly,
  isEmailSuppressed,
  issueUnsubscribeToken,
  updateEmailPreferences,
} from "@/modules/notification";
import {
  emailDeliveries,
  emailUnsubscribeLogs,
  emailUnsubscribeTokens,
  notifications,
} from "@/modules/notification/schema";
import { seedTaxonomy } from "@/modules/taxonomy";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { hashSecretToken } from "@/shared/security";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractToken(text: string): string {
  const match = /token=([A-Za-z0-9._%-]+)/.exec(text);
  if (!match) throw new Error(`Missing token in: ${text}`);
  return decodeURIComponent(match[1]!);
}

describe("V2-T08 邮件偏好中心、Worker Pre-Send 三重拦截与 V1 社区事件邮件化集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-12-14T10:00:00.000Z"));

  async function cleanup() {
    const t08EmailHashes = [
      "t08_u1@example.com",
      "t08_u2@example.com",
      "t08_author@example.com",
      "t08_watcher@example.com",
      "t08_replier@example.com",
      "t08_mention@example.com",
    ].map((e) => hashSecretToken(e.trim().toLowerCase()));
    await pool.query(
      "DELETE FROM email_deliveries WHERE idempotency_key LIKE 't08-%' OR recipient_email_hash = ANY($1::text[]) OR (recipient_account_id IS NOT NULL AND recipient_account_id NOT IN (SELECT id FROM accounts))",
      [t08EmailHashes]
    );
    await pool.query(
      "DELETE FROM email_unsubscribe_logs WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't08_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM email_unsubscribe_tokens WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't08_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM email_preferences WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't08_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM notifications WHERE recipient_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't08_%') OR recipient_account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM topics WHERE author_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't08_%')"
    );
    await pool.query("DELETE FROM nodes WHERE slug = 't08-node'");
    await pool.query("DELETE FROM tabs WHERE slug = 't08-tab'");
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 't08_%' OR email_lower LIKE 't08_%'"
    );
    await clearEmailSuppression(db, "t08_u1@example.com").catch(() => undefined);
    await clearEmailSuppression(db, "t08_u2@example.com").catch(() => undefined);
    const keys = [
      ...(await redis.keys("*10.80.*")),
      ...(await redis.keys("*t08_%")),
      ...(await redis.keys("cooldown:auth:*")),
      ...(await redis.keys("rl:auth:*")),
    ];
    if (keys.length > 0) await redis.del(...keys);
    mailAdapter.clear();
  }

  async function createVerifiedUser(username: string, email: string, ip: string) {
    const reg = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter, clock },
      { email, username, password: "Password123!", turnstileToken: "ok", remoteIp: ip }
    );
    const token = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await verifyEmailWithToken({ db, redis, clock }, { token });
    const row = await pool.query<{ id: number }>(
      `SELECT id FROM accounts WHERE public_id = $1`,
      [reg.user.publicId]
    );
    return { accountId: row.rows[0]!.id, publicId: reg.user.publicId, username, email };
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
    await seedTaxonomy(db, {
      tabs: [{ slug: "t08-tab", name: "T08频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t08-tab", slug: "t08-node", name: "T08节点", sortOrder: 1 }],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("默认偏好、禁关 mandatory、Token 只存哈希且只读校验零副作用，SMTP 5xx 永久失败自动入抑制库", async () => {
    const u1 = await createVerifiedUser("t08_user1", "t08_u1@example.com", "10.80.0.1");

    // 1. 默认偏好：community 与 trade 为 true，productUpdates 默认 false
    const prefs = await getOrCreateEmailPreferences(db, u1.accountId, clock);
    expect(prefs.communityActivityEnabled).toBe(true);
    expect(prefs.tradeUpdatesEnabled).toBe(true);
    expect(prefs.productUpdatesEnabled).toBe(false);
    expect(prefs.mandatorySecurityEmailsEnabled).toBe(true);

    // 2. 企图关闭 mandatory 必须抛 400
    await expect(
      updateEmailPreferences({ db, clock }, u1.accountId, {
        categories: ["mandatory"],
      })
    ).rejects.toMatchObject({
      code: "MANDATORY_EMAIL_CANNOT_UNSUBSCRIBE",
      status: 400,
    });

    // 3. 签发退订 Token：库中仅存哈希，GET 只读绝不修改偏好
    const { rawToken } = await issueUnsubscribeToken(db, {
      accountId: u1.accountId,
      category: "trade_updates",
      clock,
    });
    const dbTokens = await db
      .select()
      .from(emailUnsubscribeTokens)
      .where(eq(emailUnsubscribeTokens.accountId, u1.accountId));
    expect(dbTokens[0]?.tokenHash).toBe(hashSecretToken(rawToken));
    expect(JSON.stringify(dbTokens)).not.toContain(rawToken);

    const inspected = await inspectUnsubscribeTokenReadOnly(db, rawToken, clock);
    expect(inspected).toMatchObject({
      category: "trade_updates",
      alreadyUnsubscribed: false,
    });
    expect((await getOrCreateEmailPreferences(db, u1.accountId, clock)).tradeUpdatesEnabled).toBe(
      true
    );

    // 无效/过期 Token 统一抛 400
    await expect(inspectUnsubscribeTokenReadOnly(db, "bad_token_123456789")).rejects.toMatchObject(
      { code: "INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN", status: 400 }
    );

    // 4. Worker 投递遇 SMTP 5xx 永久退信 -> 写入 failed_permanent + email_suppressions，并正常返回不抛异常重试
    mailAdapter.failNext(new Error('SMTP error (550) for command "RCPT": User unknown'));
    const bounceRes = await deliverOutboxEmailJob(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        eventType: "marketplace.progress.created.v1",
        idempotencyKey: "t08-hardbounce-1",
        to: u1.email,
        recipientAccountId: u1.accountId,
        variables: {
          transactionPublicId: "tx1234567890",
          actorPartyDisplayName: "seller",
          transactionUrl: "https://hellopit.example/transactions/tx1234567890",
        },
      }
    );
    expect(bounceRes.status).toBe("failed_permanent");
    expect(await isEmailSuppressed(db, u1.email)).toBe(true);

    // Check 3 生效：后续邮件被直接抑制并正常返回
    const suppressedRes = await deliverOutboxEmailJob(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        eventType: "marketplace.progress.created.v1",
        idempotencyKey: "t08-suppressed-2",
        to: u1.email,
        recipientAccountId: u1.accountId,
        variables: {
          transactionPublicId: "tx1234567890",
          actorPartyDisplayName: "seller",
          transactionUrl: "https://hellopit.example/transactions/tx1234567890",
        },
      }
    );
    expect(suppressedRes).toMatchObject({ delivered: false, status: "suppressed" });
  });

  it("V1 社区事件（#60–#63）附带 RFC 8058 退订头发送邮件且赞同按对象聚合；退订后阻断邮件但不影响站内通知", async () => {
    const author = await createVerifiedUser("t08_author", "t08_author@example.com", "10.80.1.1");
    const watcher = await createVerifiedUser("t08_watcher", "t08_watcher@example.com", "10.80.1.2");
    const replier = await createVerifiedUser("t08_replier", "t08_replier@example.com", "10.80.1.3");
    const mentionee = await createVerifiedUser("t08_mention", "t08_mention@example.com", "10.80.1.4");

    const topic = await createTopic(
      { db, redis, clock, appUrl: "https://hellopit.example", mediaPublicBaseUrl: "https://cdn.hellopit.invalid" },
      {
        authorAccountId: author.accountId,
        authorTrustLevel: 3,
        nodeSlug: "t08-node",
        title: "T08 社区活动邮件测试主题",
        bodyMarkdown: "测试正文内容",
      }
    );

    const topicRow = await pool.query<{ id: number }>(
      `SELECT id FROM topics WHERE public_id = $1`,
      [topic.publicId]
    );
    const topicId = topicRow.rows[0]!.id;

    await toggleWatch(db, {
      accountId: watcher.accountId,
      topicPublicId: topic.publicId,
    });
    mailAdapter.clear();

    // 1. 触发回复 + @提及 + Watch（场景 #60–#62）
    await handleReplyCreatedNotification(
      { db, redis, clock, mailAdapter, appUrl: "https://hellopit.example" },
      {
        topicId,
        topicPublicId: topic.publicId,
        topicTitle: "T08 社区活动邮件测试主题",
        topicAuthorAccountId: author.accountId,
        replyPublicId: "t08rply00001",
        floor: 1,
        replyAuthorAccountId: replier.accountId,
        bodyMarkdown: `Hello @${mentionee.username} 请查看回复`,
      }
    );

    // 3 位收件人均应收到站内通知与附带 RFC 8058 头的双格式邮件
    const communityMails = mailAdapter.sentMessages.filter((m) =>
      ["t08_author@example.com", "t08_watcher@example.com", "t08_mention@example.com"].includes(
        m.to
      )
    );
    expect(communityMails).toHaveLength(3);
    for (const m of communityMails) {
      expect(m.headers?.["List-Unsubscribe"]).toContain("/email/unsubscribe?token=");
      expect(m.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      expect(m.html).toContain("/email/unsubscribe?token=");
    }

    // 2. 从 author 邮件抽取退订 Token 执行 RFC 8058 退订（幂等确认）
    const authorMail = communityMails.find((m) => m.to === author.email)!;
    const unsubToken = extractToken(authorMail.headers!["List-Unsubscribe"]!);
    const r1 = await applyUnsubscribeToken(
      { db, clock },
      { rawToken: unsubToken, source: "one_click_rfc8058" }
    );
    expect(r1).toMatchObject({ unsubscribed: true, alreadyUnsubscribed: false, category: "community_activity" });
    const r2 = await applyUnsubscribeToken(
      { db, clock },
      { rawToken: unsubToken, source: "one_click_rfc8058" }
    );
    expect(r2).toMatchObject({ unsubscribed: true, alreadyUnsubscribed: true });

    const unsubLogs = await db
      .select()
      .from(emailUnsubscribeLogs)
      .where(eq(emailUnsubscribeLogs.accountId, author.accountId));
    expect(unsubLogs).toHaveLength(2);

    // 3. 退订后再发生新的回复和赞同：author 站内通知依然生成，但邮件被 Check 2 精准拦截 (skipped_unsubscribed)
    const sentBeforeSecond = mailAdapter.sentMessages.length;
    await handleReplyCreatedNotification(
      { db, redis, clock, mailAdapter, appUrl: "https://hellopit.example" },
      {
        topicId,
        topicPublicId: topic.publicId,
        topicTitle: "T08 社区活动邮件测试主题",
        topicAuthorAccountId: author.accountId,
        replyPublicId: "t08rply00002",
        floor: 2,
        replyAuthorAccountId: replier.accountId,
        bodyMarkdown: "第二条普通回复",
      }
    );

    // author 未收邮件，仅 watcher 收到
    const mailsAfterSecond = mailAdapter.sentMessages.slice(sentBeforeSecond);
    expect(mailsAfterSecond.some((m) => m.to === author.email)).toBe(false);
    expect(mailsAfterSecond.some((m) => m.to === watcher.email)).toBe(true);

    // author 站内通知确实有 2 条
    const inAppAuthor = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientAccountId, author.accountId));
    expect(inAppAuthor.length).toBeGreaterThanOrEqual(2);

    const skippedDeliveries = await db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.recipientAccountId, author.accountId));
    expect(skippedDeliveries.some((d) => d.status === "skipped_unsubscribed")).toBe(true);

    // 4. 验证同一对象多次 Upvote 在同小时窗口内聚合只发 1 封邮件（给尚未退订的 mentionee / watcher）
    const dummyTopic2 = await createTopic(
      { db, redis, clock, appUrl: "https://hellopit.example", mediaPublicBaseUrl: "https://cdn.hellopit.invalid" },
      {
        authorAccountId: watcher.accountId,
        authorTrustLevel: 3,
        nodeSlug: "t08-node",
        title: "T08 Upvote 聚合测试主题",
        bodyMarkdown: "点赞聚合测试",
      }
    );
    const beforeUpvoteCount = mailAdapter.sentMessages.length;
    await handleUpvoteNotification(
      { db, redis, clock, mailAdapter, appUrl: "https://hellopit.example" },
      {
        targetType: "topic",
        targetPublicId: dummyTopic2.publicId,
        topicPublicId: dummyTopic2.publicId,
        floor: null,
        recipientAccountId: watcher.accountId,
        voterAccountId: replier.accountId,
        titleExcerpt: "T08 Upvote 聚合测试主题",
      }
    );
    await handleUpvoteNotification(
      { db, redis, clock, mailAdapter, appUrl: "https://hellopit.example" },
      {
        targetType: "topic",
        targetPublicId: dummyTopic2.publicId,
        topicPublicId: dummyTopic2.publicId,
        floor: null,
        recipientAccountId: watcher.accountId,
        voterAccountId: mentionee.accountId,
        titleExcerpt: "T08 Upvote 聚合测试主题",
      }
    );
    const upvoteMails = mailAdapter.sentMessages
      .slice(beforeUpvoteCount)
      .filter((m) => m.to === watcher.email);
    expect(upvoteMails).toHaveLength(1);
    expect(upvoteMails[0]?.subject).toContain("赞同");
  });
});
