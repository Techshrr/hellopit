import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addEmailDomainAllowlistEntry,
  confirmEmailChange,
  confirmPasswordReset,
  loginWithPassword,
  reauthenticateWithPassword,
  registerWithEmail,
  removeEmailDomainAllowlistEntry,
  requestEmailChange,
  requestPasswordReset,
  resendVerificationEmail,
  setAccountPassword,
  updateAccountPreferences,
  verifyEmailWithToken,
} from "@/modules/identity";
import { emailDeliveries } from "@/modules/notification/schema";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { outboxEvents } from "@/shared/outbox/schema";
import { createRedisClient } from "@/shared/redis";
import { executeWorkerJobPayload } from "@/worker/jobs";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractToken(text: string): string {
  const match = /token=([A-Za-z0-9._%-]+)/.exec(text);
  if (!match) {
    throw new Error(`No token found in email body: ${text}`);
  }
  return decodeURIComponent(match[1]!);
}

describe("V2-T07 路径 A 零明文落库直发、失败重签发与路径 B Outbox Worker 前置拦截集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-12-14T03:00:00.000Z"));

  async function cleanup() {
    await pool.query(
      "DELETE FROM email_deliveries WHERE recipient_email_masked LIKE '%t07_%' OR event_type LIKE 'identity.%'"
    );
    await pool.query(
      "DELETE FROM outbox_events WHERE event_type LIKE 'identity.%'"
    );
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 't07_%' OR email_lower LIKE 't07_%'"
    );
    await pool.query(
      "DELETE FROM email_domain_allowlist WHERE normalized_domain = 't07drop.example'"
    );
    const keys = [
      ...(await redis.keys("*10.70.*")),
      ...(await redis.keys("*t07_%")),
      ...(await redis.keys("cooldown:auth:*")),
      ...(await redis.keys("rl:auth:*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    mailAdapter.clear();
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("路径 A 邮件应双格式渲染且明文 Token 零落 outbox_events/email_deliveries，直发失败作废旧哈希安全重签发", async () => {
    const deps = {
      db,
      redis,
      mailAdapter,
      turnstileAdapter,
      clock,
      appUrl: "https://hellopit.example",
    };

    // 1. 注册触发路径 A 集中模板验证邮件
    const reg = await registerWithEmail(deps, {
      email: "t07_u1@example.com",
      username: "t07_user1",
      password: "Password123!",
      turnstileToken: "ok",
      remoteIp: "10.70.0.1",
    });

    expect(mailAdapter.sentMessages).toHaveLength(1);
    const verifyMsg = mailAdapter.sentMessages[0]!;
    expect(verifyMsg.html).toContain("<!DOCTYPE html>");
    expect(verifyMsg.html).toContain('lang="zh-CN"');
    const firstToken = extractToken(verifyMsg.text);

    // 验证明文 Token 绝对没有落入 outbox_events 或 email_deliveries
    const outboxAfterReg = await db
      .select()
      .from(outboxEvents)
      .where(like(outboxEvents.idempotencyKey, `%${reg.user.publicId}%`));
    expect(outboxAfterReg).toHaveLength(0);

    const deliveryRows = await db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.templateId, "account.email_verification"));
    expect(deliveryRows.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(deliveryRows)).not.toContain(firstToken);
    expect(deliveryRows[0]!.deliveryPath).toBe("direct_a");
    expect(deliveryRows[0]!.status).toBe("sent");

    // 2. 模拟一次直发失败：应作废刚签发的 Token 并允许冷却后重签发新 Token
    const acctIdRes = await pool.query<{ id: number }>(
      `SELECT id FROM accounts WHERE public_id = $1`,
      [reg.user.publicId]
    );
    const accountId = acctIdRes.rows[0]!.id;

    mailAdapter.failNext(new Error("Simulated transient SMTP error"));
    await expect(
      resendVerificationEmail(deps, { accountId, remoteIp: "10.70.0.2" })
    ).rejects.toThrow("Simulated transient SMTP error");

    // 旧 token 已被作废，消费会报 INVALID_OR_EXPIRED_TOKEN
    await expect(
      verifyEmailWithToken(deps, { token: firstToken })
    ).rejects.toMatchObject({ code: "INVALID_OR_EXPIRED_TOKEN" });

    // 冷却期后重新签发全新 Token 成功激活（清理 Redis 真实 TTL 冷却键）
    clock.advanceBy(65_000);
    await redis.del(`cooldown:auth:resend-verify:acct:${accountId}`);
    await resendVerificationEmail(deps, { accountId, remoteIp: "10.70.0.2" });
    const resendMsg = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    const secondToken = extractToken(resendMsg.text);
    expect(secondToken).not.toBe(firstToken);

    await verifyEmailWithToken(deps, { token: secondToken });

    // 切换账户语言偏好为 en 后请求密码重置：输出英文双格式路径 A 邮件
    await updateAccountPreferences({ db, clock }, accountId, {
      locale: "en",
      timeZone: "America/Los_Angeles",
    });

    await requestPasswordReset(deps, {
      email: "t07_u1@example.com",
      remoteIp: "10.70.0.3",
    });
    const resetMsg = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    expect(resetMsg.subject).toBe("HelloPit password reset instructions");
    expect(resetMsg.html).toContain('lang="en"');
    const resetToken = extractToken(resetMsg.text);

    // 确认密码重置后，同事务写入路径 B Outbox (`identity.password.changed.v1`)，且 Token 零落库
    await confirmPasswordReset(deps, {
      token: resetToken,
      newPassword: "NewStrongPassword123!",
    });

    const pwOutboxRows = await db
      .select()
      .from(outboxEvents)
      .where(like(outboxEvents.idempotencyKey, `%${reg.user.publicId}%`));
    expect(pwOutboxRows.map((r) => r.eventType)).toContain("identity.password.changed.v1");
    expect(JSON.stringify(pwOutboxRows)).not.toContain(resetToken);

    // 通过 Worker 消费路径 B 邮件事件 -> 成功投递 en 双格式邮件
    const pwEvt = pwOutboxRows.find((r) => r.eventType === "identity.password.changed.v1")!;
    const workerRes = await executeWorkerJobPayload(
      db,
      pwEvt.eventType,
      pwEvt.payload,
      { redis, mailAdapter, clock, appUrl: "https://hellopit.example" }
    );
    expect(workerRes).toMatchObject({
      delivered: true,
      status: "sent",
      templateId: "account.password_changed",
    });
    const pwChangedMail = mailAdapter.sentMessages[mailAdapter.sentMessages.length - 1]!;
    expect(pwChangedMail.subject).toBe("Your HelloPit password has been changed");
  });

  it("路径 B 换绑告警与完成通知进入 Outbox；若收件域名在排队期间被移出白名单，Worker 应落库 blocked_allowlist 并正常完成不重试", async () => {
    const deps = {
      db,
      redis,
      mailAdapter,
      turnstileAdapter,
      clock,
      appUrl: "https://hellopit.example",
    };

    // 准备 Admin 与一个临时域用户
    const adminReg = await registerWithEmail(deps, {
      email: "t07_admin@example.com",
      username: "t07_admin01",
      password: "Password123!",
      turnstileToken: "ok",
      remoteIp: "10.70.1.1",
    });
    const adminVerify = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await verifyEmailWithToken(deps, { token: adminVerify });
    const adminAcct = await pool.query<{ id: number }>(
      `UPDATE accounts SET role = 'admin' WHERE public_id = $1 RETURNING id`,
      [adminReg.user.publicId]
    );
    const adminId = adminAcct.rows[0]!.id;

    await addEmailDomainAllowlistEntry(
      { db, redis, clock },
      {
        actorAccountId: adminId,
        actorUsername: "t07_admin01",
        domain: "t07drop.example",
        reason: "V2-T07 worker gate test",
      }
    );

    const dropReg = await registerWithEmail(deps, {
      email: "t07_drop@t07drop.example",
      username: "t07_dropuser",
      password: "Password123!",
      turnstileToken: "ok",
      remoteIp: "10.70.1.2",
    });
    const dropVerify = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await verifyEmailWithToken(deps, { token: dropVerify });
    const dropSession = await loginWithPassword(deps, {
      email: "t07_drop@t07drop.example",
      password: "Password123!",
      remoteIp: "10.70.1.3",
    });
    const dropAcct = await pool.query<{ id: number }>(
      `SELECT id FROM accounts WHERE public_id = $1`,
      [dropReg.user.publicId]
    );
    const dropAcctId = dropAcct.rows[0]!.id;

    await reauthenticateWithPassword(deps, {
      accountId: dropAcctId,
      sessionPublicId: dropSession.sessionPublicId,
      currentPassword: "Password123!",
    });

    // 申请换绑 -> 同事务往 Outbox 写入旧邮箱安全告警 `identity.email_change.alert.v1`
    await requestEmailChange(deps, {
      accountId: dropAcctId,
      sessionPublicId: dropSession.sessionPublicId,
      newEmail: "t07_newok@example.com",
      remoteIp: "10.70.1.4",
    });

    // 确认换绑前：模拟旧域名 t07drop.example 在 Outbox 排队期间被移出白名单
    await removeEmailDomainAllowlistEntry(
      { db, redis, clock },
      {
        actorAccountId: adminId,
        actorUsername: "t07_admin01",
        domain: "t07drop.example",
        reason: "Domain removed while alert event queued",
      }
    );

    const queuedAlert = (
      await db
        .select()
        .from(outboxEvents)
        .where(like(outboxEvents.idempotencyKey, `%${dropReg.user.publicId}%`))
    ).find((e) => e.eventType === "identity.email_change.alert.v1");
    expect(queuedAlert).toBeDefined();

    const sentCountBefore = mailAdapter.sentMessages.length;
    const gateRes = await executeWorkerJobPayload(
      db,
      queuedAlert!.eventType,
      {
        ...(queuedAlert!.payload as Record<string, unknown>),
        outboxEventId: queuedAlert!.id,
      },
      { redis, mailAdapter, clock, appUrl: "https://hellopit.example" }
    );
    // Worker 不抛异常，返回 blocked_allowlist，绝不进 dead_letter，也绝不实际发信
    expect(gateRes).toMatchObject({
      delivered: false,
      status: "blocked_allowlist",
      templateId: "account.email_change_alert",
    });
    expect(mailAdapter.sentMessages.length).toBe(sentCountBefore);

    const blockedDeliveries = await db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.outboxEventId, queuedAlert!.id));
    expect(blockedDeliveries[0]?.status).toBe("blocked_allowlist");

    // 继续确认换绑 -> `identity.email_change.completed.v1` 发往新允许域邮箱 `t07_newok@example.com` 成功
    const changeToken = extractToken(mailAdapter.sentMessages.at(-1)!.text);
    await confirmEmailChange(deps, { token: changeToken });

    const doneEvt = (
      await db
        .select()
        .from(outboxEvents)
        .where(like(outboxEvents.idempotencyKey, `%${dropReg.user.publicId}%`))
    ).find((e) => e.eventType === "identity.email_change.completed.v1");
    expect(doneEvt).toBeDefined();

    const doneRes = await executeWorkerJobPayload(
      db,
      doneEvt!.eventType,
      doneEvt!.payload,
      { redis, mailAdapter, clock, appUrl: "https://hellopit.example" }
    );
    expect(doneRes).toMatchObject({
      delivered: true,
      status: "sent",
      templateId: "account.email_change_completed",
    });

    // 验证 setAccountPassword 也生成 Outbox 安全通知
    await setAccountPassword(deps, {
      accountId: dropAcctId,
      sessionPublicId: dropSession.sessionPublicId,
      newPassword: "UpdatedPass123!",
    });
    const setPwEvt = (
      await db
        .select()
        .from(outboxEvents)
        .where(like(outboxEvents.idempotencyKey, `%${dropReg.user.publicId}%`))
    ).find((e) => e.eventType === "identity.password.changed.v1");
    expect(setPwEvt).toBeDefined();
  });
});
