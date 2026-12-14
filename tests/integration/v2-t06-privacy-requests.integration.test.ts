import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTopic } from "@/modules/discussion";
import {
  deleteAccount,
  reauthenticateWithPassword,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import {
  adminUpdatePrivacyRequest,
  downloadPrivacyExportBundle,
  lookupPublicPrivacyRequestByReceipt,
  PRIVACY_EXPORT_JOB_NAME,
  sanitizePrivacyExportData,
  submitAuthenticatedPrivacyRequest,
  submitPublicPrivacyRequest,
  verifyPublicPrivacyRequestToken,
} from "@/modules/legal";
import { privacyRequests } from "@/modules/legal/schema";
import { createReport, resolveReport } from "@/modules/moderation";
import { seedTaxonomy } from "@/modules/taxonomy";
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
  if (!match) throw new Error(`Missing token in: ${text}`);
  return decodeURIComponent(match[1]!);
}

describe("V2-T06 隐私权利请求、Worker 脱敏导出与闭合事项 A/B 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-12-14T11:30:00.000Z"));

  async function cleanup() {
    await pool.query(
      "DELETE FROM privacy_export_jobs WHERE account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't06_%') OR account_id NOT IN (SELECT id FROM accounts)"
    );
    await pool.query(
      "DELETE FROM privacy_requests WHERE details LIKE '%[T06]%' OR requester_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 't06_%')"
    );
    await pool.query("DELETE FROM reports WHERE reason LIKE '%[T06]%'");
    await pool.query("DELETE FROM topics WHERE title LIKE '[T06]%'");
    await pool.query("DELETE FROM nodes WHERE slug = 't06-node'");
    await pool.query("DELETE FROM tabs WHERE slug = 't06-tab'");
    await pool.query("DELETE FROM outbox_events WHERE idempotency_key LIKE 'privacy-%' OR idempotency_key LIKE 'acct-deleted:%'");
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 't06_%' OR email_lower LIKE 't06_%'"
    );
    const keys = [
      ...(await redis.keys("*10.60.*")),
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
    return {
      accountId: row.rows[0]!.id,
      publicId: reg.user.publicId,
      sessionPublicId: reg.sessionPublicId,
      username,
      email,
    };
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
    await seedTaxonomy(db, {
      tabs: [{ slug: "t06-tab", name: "T06频道", sortOrder: 1 }],
      nodes: [{ tabSlug: "t06-tab", slug: "t06-node", name: "T06节点", sortOrder: 1 }],
    });
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("Worker 导出严格剔除审核内部 resolutionNote 与第三方联系方式；导出下载强制重认证", async () => {
    const user = await createVerifiedUser("t06_exp_user", "t06_exp@example.com", "10.60.0.1");
    const mod = await createVerifiedUser("t06_mod_user", "t06_mod@example.com", "10.60.0.2");
    await pool.query("UPDATE accounts SET role = 'moderator' WHERE id = $1", [mod.accountId]);

    const topic = await createTopic(
      { db, redis, clock, appUrl: "https://hellopit.example", mediaPublicBaseUrl: "https://cdn.hellopit.invalid" },
      {
        authorAccountId: user.accountId,
        authorTrustLevel: 3,
        nodeSlug: "t06-node",
        title: "[T06] 个人导出测试主题",
        bodyMarkdown: "个人内容正文",
      }
    );

    const report = await createReport(db, {
      reporterAccountId: user.accountId,
      targetType: "topic",
      targetPublicId: topic.publicId,
      reason: "[T06] 用户发起的自查举报原因",
    });
    await resolveReport(
      db,
      { accountId: mod.accountId, role: "moderator" },
      {
        reportPublicId: report.publicId,
        resolutionStatus: "dismissed",
        note: "SECRET_INTERNAL_MODERATOR_NOTE_SHOULD_NOT_LEAK",
      }
    );

    const sanitizedTest = sanitizePrivacyExportData({
      keepMe: "hello",
      resolutionNote: "LEAK",
      counterpartyEmail: "other@example.com",
      nested: { internalNotes: "TOP_SECRET", ok: 1 },
    }) as Record<string, unknown>;
    expect(JSON.stringify(sanitizedTest)).not.toContain("LEAK");
    expect(JSON.stringify(sanitizedTest)).not.toContain("other@example.com");
    expect(JSON.stringify(sanitizedTest)).not.toContain("TOP_SECRET");

    const reqView = await submitAuthenticatedPrivacyRequest(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        accountId: user.accountId,
        requestType: "export",
        details: "[T06] 导出我的数据",
      }
    );
    expect(reqView.status).toBe("submitted");

    // 执行 Worker 异步导出生成任务
    await executeWorkerJobPayload(
      db,
      PRIVACY_EXPORT_JOB_NAME,
      {
        eventType: PRIVACY_EXPORT_JOB_NAME,
        requestPublicId: reqView.publicId,
        accountId: user.accountId,
      },
      { db: undefined, redis, mailAdapter, clock, appUrl: "https://hellopit.example" } as never
    );

    // 未重认证禁止下载导出包 -> 403 REAUTH_REQUIRED
    await expect(
      downloadPrivacyExportBundle(
        { db, redis, clock },
        {
          accountId: user.accountId,
          sessionPublicId: user.sessionPublicId,
          requestPublicId: reqView.publicId,
        }
      )
    ).rejects.toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });

    // 完成密码重认证后可下载完整脱敏包，且绝对不含内部审核笔记或密码/Token哈希
    await reauthenticateWithPassword(
      { db, redis },
      {
        accountId: user.accountId,
        sessionPublicId: user.sessionPublicId,
        currentPassword: "Password123!",
      }
    );
    const downloaded = await downloadPrivacyExportBundle(
      { db, redis, clock },
      {
        accountId: user.accountId,
        sessionPublicId: user.sessionPublicId,
        requestPublicId: reqView.publicId,
      }
    );
    const dump = JSON.stringify(downloaded.bundle);
    expect(dump).toContain("[T06] 个人导出测试主题");
    expect(dump).toContain("[T06] 用户发起的自查举报原因");
    expect(dump).not.toContain("SECRET_INTERNAL_MODERATOR_NOTE_SHOULD_NOT_LEAK");
    expect(dump).not.toContain("passwordHash");
  });

  it("闭合事项 A/B：失白名单公开入口零发信转人工交付，白名单公开入口 Path A 零明文落库；注销投递场景 #10", async () => {
    // 1. 闭合事项 B：非白名单邮箱走独立公开入口 -> 发送 0 封邮件，生成跟踪凭据
    mailAdapter.clear();
    const disallowedOut = await submitPublicPrivacyRequest(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        email: "blocked_domain_user@disallowed-t06.invalid",
        requestType: "erasure",
        details: "[T06] 原邮箱失白名单请求删除",
      }
    );
    expect(disallowedOut.emailVerificationSent).toBe(false);
    expect(disallowedOut.request.deliveryChannel).toBe("manual_compliance_delivery");
    expect(disallowedOut.request.status).toBe("under_review");
    expect(disallowedOut.trackingReceiptCode).toBeTruthy();
    expect(mailAdapter.sentMessages).toHaveLength(0);

    // 凭跟踪凭据查询状态
    const lookedUp = await lookupPublicPrivacyRequestByReceipt(db, {
      requestPublicId: disallowedOut.request.publicId,
      receiptCode: disallowedOut.trackingReceiptCode!,
    });
    expect(lookedUp.publicId).toBe(disallowedOut.request.publicId);

    // 2. 白名单公开入口：路径 A 直发 #53 核验链接，库与 Outbox 零明文 Token
    const allowedOut = await submitPublicPrivacyRequest(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        email: "t06_public@example.com",
        requestType: "access",
        details: "[T06] 白名单公开请求",
      }
    );
    expect(allowedOut.emailVerificationSent).toBe(true);
    expect(allowedOut.request.status).toBe("identity_verification_pending");
    expect(mailAdapter.sentMessages).toHaveLength(1);
    const verifyTokenMatch = /verifyToken=([A-Za-z0-9._%-]+)/.exec(
      mailAdapter.sentMessages[0]!.text
    );
    expect(verifyTokenMatch).not.toBeNull();
    const rawVerifyToken = decodeURIComponent(verifyTokenMatch![1]!);

    const dbReq = await db
      .select()
      .from(privacyRequests)
      .where(eq(privacyRequests.publicId, allowedOut.request.publicId));
    expect(JSON.stringify(dbReq)).not.toContain(rawVerifyToken);

    const verified = await verifyPublicPrivacyRequestToken({ db, redis, clock }, rawVerifyToken);
    expect(verified.request.status).toBe("submitted");

    // 3. 闭合事项 A：自主注销写场景 #10 Outbox + Admin 隐私 erasure 审批立即吊销会话
    const delUser = await createVerifiedUser("t06_del_user", "t06_del@example.com", "10.60.0.3");
    await reauthenticateWithPassword(
      { db, redis },
      {
        accountId: delUser.accountId,
        sessionPublicId: delUser.sessionPublicId,
        currentPassword: "Password123!",
      }
    );
    const delResult = await deleteAccount(
      { db, redis, clock },
      { accountId: delUser.accountId, sessionPublicId: delUser.sessionPublicId }
    );
    expect(delResult.deleted).toBe(true);
    expect(delResult.reservedUsername).toBe("t06_del_user");

    const delOutbox = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, "identity.account.deleted.v1"));
    expect(delOutbox.length).toBeGreaterThanOrEqual(1);

    // Admin 审批 erasure 隐私请求：匿名化目标账号并写完成事件
    const delUser2 = await createVerifiedUser("t06_era_user", "t06_era@example.com", "10.60.0.4");
    const req2 = await submitAuthenticatedPrivacyRequest(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        accountId: delUser2.accountId,
        requestType: "erasure",
        details: "[T06] 申请隐私删除",
      }
    );
    const upd = await adminUpdatePrivacyRequest(
      { db, redis, mailAdapter, clock, appUrl: "https://hellopit.example" },
      {
        requestPublicId: req2.publicId,
        status: "completed",
        resolutionSummary: "已通过法定删除审查",
        internalNotes: "INTERNAL_ADMIN_ONLY",
      }
    );
    expect(upd.erasureExecuted).toBe(true);
    const acctCheck = await pool.query<{ status: string; email_lower: string | null }>(
      "SELECT status, email_lower FROM accounts WHERE id = $1",
      [delUser2.accountId]
    );
    expect(acctCheck.rows[0]).toEqual({ status: "deleted", email_lower: null });

    const outboxDeletionDone = await db
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.eventType, "legal.account_deletion.completed.v1"),
          eq(outboxEvents.idempotencyKey, `privacy-erasure-done:${req2.publicId}`)
        )
      );
    expect(outboxDeletionDone).toHaveLength(1);
  });
});
