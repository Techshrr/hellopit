import crypto from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type Redis from "ioredis";
import {
  anonymizeAccountByPrivacyRequest,
  evaluateEmailDomainAllowance,
  getAccountEmailContactForNotification,
  isSessionReauthenticated,
} from "@/modules/identity";
import { createMailAdapter, type MailAdapter } from "@/shared/adapters";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { enqueueOutboxEvent } from "@/shared/outbox";
import {
  resolveDefaultEmailDispatchPort,
  type EmailDispatchPort,
} from "@/shared/ports/email-dispatch";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { getRedis } from "@/shared/redis";
import { generateOpaqueToken, hashSecretToken } from "@/shared/security";
import { LegalError } from "./errors";
import { checkJurisdictionPolicy } from "./jurisdiction-service";
import { privacyExportJobs, privacyRequests, retentionRules } from "./schema";

export const PRIVACY_EXPORT_JOB_NAME = "legal.privacy_export.generate" as const;

export const PRIVACY_REQUEST_TYPES = [
  "access",
  "export",
  "rectification",
  "erasure",
  "complaint",
] as const;
export type PrivacyRequestType = (typeof PRIVACY_REQUEST_TYPES)[number];

export const PRIVACY_REQUEST_STATUSES = [
  "identity_verification_pending",
  "submitted",
  "under_review",
  "in_progress",
  "completed",
  "rejected",
] as const;
export type PrivacyRequestStatus = (typeof PRIVACY_REQUEST_STATUSES)[number];

export type PrivacyDeliveryChannel =
  | "authenticated_session_download"
  | "manual_compliance_delivery";

export interface PublicPrivacyRequestView {
  publicId: string;
  requestType: PrivacyRequestType;
  status: PrivacyRequestStatus;
  deliveryChannel: PrivacyDeliveryChannel;
  requesterEmailMasked: string;
  requesterEmailAllowlisted: boolean;
  countryCode: string | null;
  slaDueAt: string | null;
  details: string;
  resolutionSummary: string;
  exportStatus: string | null;
  exportExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface AdminPrivacyRequestView extends PublicPrivacyRequestView {
  requesterAccountId: number | null;
  internalNotes: string;
  verifiedAt: string | null;
}

export interface PrivacyDeps {
  db: Database;
  redis?: Redis;
  mailAdapter?: MailAdapter;
  clock?: Clock;
  appUrl?: string;
  emailDispatchPort?: EmailDispatchPort | null;
  verificationTtlMinutes?: number;
  exportTtlHours?: number;
}

function getAppUrl(deps: Pick<PrivacyDeps, "appUrl">): string {
  return (deps.appUrl ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

function hashEmail(emailLower: string): string {
  return crypto.createHash("sha256").update(emailLower.trim().toLowerCase(), "utf8").digest("hex");
}

function maskEmail(emailLower: string): string {
  const trimmed = emailLower.trim().toLowerCase();
  const at = trimmed.indexOf("@");
  if (at <= 0) return "***";
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (local.length <= 2) {
    return `${local[0] ?? "*"}***@${domain}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

function getRequestTypeLabel(type: PrivacyRequestType): string {
  if (type === "access") return "个人数据访问";
  if (type === "export") return "个人数据可携带导出";
  if (type === "rectification") return "个人资料更正";
  if (type === "erasure") return "法定删除与账户注销";
  return "隐私合规投诉/复议";
}

function getStatusLabel(status: PrivacyRequestStatus): string {
  if (status === "identity_verification_pending") return "待核验身份";
  if (status === "submitted") return "已受理";
  if (status === "under_review") return "合规审核中";
  if (status === "in_progress") return "处理执行中";
  if (status === "completed") return "已完成";
  return "未获批准/部分驳回";
}

const BANNED_EXPORT_KEY_PATTERN =
  /^(resolutionNote|resolution_note|internalNotes|internal_notes|passwordHash|password_hash|tokenHash|token_hash|verificationTokenHash|verification_token_hash|rawToken|raw_token|secret|idNumber|identityNumber|documentNumber|evidenceObjectKey|evidence_object_key|counterpartyEmail|counterparty_email|counterpartyPhone|counterparty_phone|thirdPartyContacts|third_party_contacts|disclosedContacts|disclosed_contacts)$/i;

/**
 * 递归剥离任何第三方联系方式、内部审核笔记、密码/Token 哈希及证件敏感字段（V2-T06 安全红线）。
 */
export function sanitizePrivacyExportData(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePrivacyExportData(item));
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (BANNED_EXPORT_KEY_PATTERN.test(k)) {
        continue;
      }
      out[k] = sanitizePrivacyExportData(v);
    }
    return out;
  }
  return value;
}

async function resolveSlaDueAt(
  db: Database,
  countryCode: string | null | undefined,
  now: Date
): Promise<{ normalizedCountryCode: string | null; slaDueAt: Date | null }> {
  const cleaned = countryCode?.trim().toUpperCase() || null;
  if (!cleaned || !/^[A-Z]{2}$/.test(cleaned)) {
    return { normalizedCountryCode: null, slaDueAt: null };
  }
  const policy = await checkJurisdictionPolicy(db, cleaned);
  if (!policy.privacyRequestSlaDays) {
    return { normalizedCountryCode: cleaned, slaDueAt: null };
  }
  const due = new Date(now.getTime() + policy.privacyRequestSlaDays * 24 * 60 * 60 * 1000);
  return { normalizedCountryCode: cleaned, slaDueAt: due };
}

function toPublicView(
  reqRow: typeof privacyRequests.$inferSelect,
  exportJob?: typeof privacyExportJobs.$inferSelect | null
): PublicPrivacyRequestView {
  return {
    publicId: reqRow.publicId,
    requestType: reqRow.requestType as PrivacyRequestType,
    status: reqRow.status as PrivacyRequestStatus,
    deliveryChannel: reqRow.deliveryChannel as PrivacyDeliveryChannel,
    requesterEmailMasked: reqRow.requesterEmailMasked,
    requesterEmailAllowlisted: reqRow.requesterEmailAllowlisted,
    countryCode: reqRow.countryCode,
    slaDueAt: reqRow.slaDueAt ? reqRow.slaDueAt.toISOString() : null,
    details: reqRow.details,
    resolutionSummary: reqRow.resolutionSummary,
    exportStatus: exportJob?.status ?? null,
    exportExpiresAt: exportJob?.expiresAt ? exportJob.expiresAt.toISOString() : null,
    createdAt: reqRow.createdAt.toISOString(),
    updatedAt: reqRow.updatedAt.toISOString(),
    completedAt: reqRow.completedAt ? reqRow.completedAt.toISOString() : null,
  };
}

function toAdminView(
  reqRow: typeof privacyRequests.$inferSelect,
  exportJob?: typeof privacyExportJobs.$inferSelect | null
): AdminPrivacyRequestView {
  return {
    ...toPublicView(reqRow, exportJob),
    requesterAccountId: reqRow.requesterAccountId ?? null,
    internalNotes: reqRow.internalNotes,
    verifiedAt: reqRow.verifiedAt ? reqRow.verifiedAt.toISOString() : null,
  };
}

/**
 * 已登录用户提交隐私请求（兼容因原邮箱域名移出白名单而处于受控恢复会话的用户）：
 * - 若账户邮箱仍在白名单内，投递场景 #52；若已不在白名单内，绝不发信，仅通过受控认证会话交付或人工合规交付。
 */
export async function submitAuthenticatedPrivacyRequest(
  deps: PrivacyDeps,
  input: {
    accountId: number;
    requestType: PrivacyRequestType;
    countryCode?: string | null;
    details?: string;
    locale?: string | null;
  }
): Promise<PublicPrivacyRequestView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const contact = await getAccountEmailContactForNotification(deps.db, input.accountId);
  const contactEmailLower = contact?.email?.trim().toLowerCase() ?? null;
  if (!contactEmailLower || !contact) {
    throw new LegalError(
      "NO_EMAIL_ON_ACCOUNT",
      400,
      "当前账户缺少可用联系邮箱，请使用独立公开隐私请求入口提交"
    );
  }

  const allowDecision = await evaluateEmailDomainAllowance(
    { db: deps.db, redis: deps.redis ?? getRedis(), clock },
    contactEmailLower,
    { expectEmailAddress: true }
  );
  const { normalizedCountryCode, slaDueAt } = await resolveSlaDueAt(
    deps.db,
    input.countryCode,
    now
  );

  const effectiveLocale = input.locale ?? contact.locale ?? "zh-CN";
  const deliveryChannel: PrivacyDeliveryChannel = "authenticated_session_download";
  const details = (input.details ?? "").trim().slice(0, 4000);

  return deps.db.transaction(async (tx) => {
    const reqRow = await withPublicIdCollisionRetry(async (publicId) => {
      const inserted = await tx
        .insert(privacyRequests)
        .values({
          publicId,
          requesterAccountId: input.accountId,
          requesterEmailHash: hashEmail(contactEmailLower),
          requesterEmailMasked: maskEmail(contactEmailLower),
          requesterEmailAllowlisted: allowDecision.allowed,
          requestType: input.requestType,
          status: "submitted",
          deliveryChannel,
          verifiedAt: now,
          countryCode: normalizedCountryCode,
          locale: effectiveLocale,
          slaDueAt,
          details,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted[0]!;
    });

    let exportJob: typeof privacyExportJobs.$inferSelect | null = null;
    if (input.requestType === "export") {
      exportJob = await withPublicIdCollisionRetry(async (exportPublicId) => {
        const insertedJob = await tx
          .insert(privacyExportJobs)
          .values({
            publicId: exportPublicId,
            privacyRequestId: reqRow.id,
            accountId: input.accountId,
            status: "queued",
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        return insertedJob[0]!;
      });

      await enqueueOutboxEvent(tx, {
        eventType: PRIVACY_EXPORT_JOB_NAME,
        idempotencyKey: `privacy-export:${reqRow.publicId}`,
        payload: {
          eventType: PRIVACY_EXPORT_JOB_NAME,
          requestPublicId: reqRow.publicId,
          accountId: input.accountId,
        },
        clock,
      });
    }

    if (allowDecision.allowed) {
      await enqueueOutboxEvent(tx, {
        eventType: "legal.privacy_request.submitted.v1",
        idempotencyKey: `privacy-req-submitted:${reqRow.publicId}`,
        payload: {
          eventType: "legal.privacy_request.submitted.v1",
          idempotencyKey: `privacy-req-submitted:${reqRow.publicId}`,
          to: contactEmailLower,
          recipientAccountId: input.accountId,
          locale: effectiveLocale,
          timeZone: contact.timeZone,
          variables: {
            requestPublicId: reqRow.publicId,
            requestTypeLabel: getRequestTypeLabel(input.requestType),
            submittedAtFormatted: now.toISOString(),
            privacyCenterUrl: `${getAppUrl(deps)}/legal/privacy-requests`,
          },
        },
        clock,
      });
    }

    return toPublicView(reqRow, exportJob);
  });
}

export async function listMyPrivacyRequests(
  db: Database,
  accountId: number
): Promise<PublicPrivacyRequestView[]> {
  const rows = await db
    .select()
    .from(privacyRequests)
    .where(eq(privacyRequests.requesterAccountId, accountId))
    .orderBy(desc(privacyRequests.createdAt));

  if (rows.length === 0) return [];
  const jobs = await db
    .select()
    .from(privacyExportJobs)
    .where(eq(privacyExportJobs.accountId, accountId));
  const jobByReqId = new Map(jobs.map((j) => [j.privacyRequestId, j] as const));

  return rows.map((row) => toPublicView(row, jobByReqId.get(row.id) ?? null));
}

/**
 * 独立受控公开隐私请求入口（用于无法登录、账户已停用或原邮箱失去白名单资格用户）：
 * - 若邮箱仍在白名单内：路径 A 直发核验邮件 #53，明文 Token 不落库/不进 Outbox；
 * - 若邮箱已不在白名单内：绝不发送任何邮件（遵守 Default Deny），转入人工合规交付通道并返回跟踪凭据。
 */
export async function submitPublicPrivacyRequest(
  deps: PrivacyDeps,
  input: {
    email: string;
    requestType: PrivacyRequestType;
    countryCode?: string | null;
    details?: string;
    locale?: string | null;
  }
): Promise<{
  request: PublicPrivacyRequestView;
  emailVerificationSent: boolean;
  trackingReceiptCode?: string;
}> {
  const emailLower = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
    throw new LegalError("INVALID_EMAIL", 400, "请提供有效的联系邮箱格式");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const allowDecision = await evaluateEmailDomainAllowance(
    { db: deps.db, redis: deps.redis, clock },
    emailLower,
    { expectEmailAddress: true }
  );

  const { normalizedCountryCode, slaDueAt } = await resolveSlaDueAt(
    deps.db,
    input.countryCode,
    now
  );

  const rawToken = generateOpaqueToken(24);
  const tokenHash = hashSecretToken(rawToken);
  const ttlMinutes = deps.verificationTtlMinutes ?? 30;
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);
  const effectiveLocale = input.locale === "en" ? "en" : "zh-CN";
  const details = (input.details ?? "").trim().slice(0, 4000);

  if (!allowDecision.allowed) {
    // 闭合事项 B：非白名单域禁止一切外发邮件，改走受控跟踪凭据 + 人工合规交付
    const reqRow = await withPublicIdCollisionRetry(async (publicId) => {
      const inserted = await deps.db
        .insert(privacyRequests)
        .values({
          publicId,
          requesterAccountId: null,
          requesterEmailHash: hashEmail(emailLower),
          requesterEmailMasked: maskEmail(emailLower),
          requesterEmailAllowlisted: false,
          requestType: input.requestType,
          status: "under_review",
          deliveryChannel: "manual_compliance_delivery",
          verificationTokenHash: tokenHash,
          countryCode: normalizedCountryCode,
          locale: effectiveLocale,
          slaDueAt,
          details,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted[0]!;
    });

    return {
      request: toPublicView(reqRow),
      emailVerificationSent: false,
      trackingReceiptCode: rawToken,
    };
  }

  const reqRow = await withPublicIdCollisionRetry(async (publicId) => {
    const inserted = await deps.db
      .insert(privacyRequests)
      .values({
        publicId,
        requesterAccountId: null,
        requesterEmailHash: hashEmail(emailLower),
        requesterEmailMasked: maskEmail(emailLower),
        requesterEmailAllowlisted: true,
        requestType: input.requestType,
        status: "identity_verification_pending",
        deliveryChannel: "authenticated_session_download",
        verificationTokenHash: tokenHash,
        verificationExpiresAt: expiresAt,
        countryCode: normalizedCountryCode,
        locale: effectiveLocale,
        slaDueAt,
        details,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return inserted[0]!;
  });

  const dispatchPort =
    deps.emailDispatchPort ??
    resolveDefaultEmailDispatchPort({
      db: deps.db,
      redis: deps.redis,
      clock,
      appUrl: getAppUrl(deps),
      mailAdapter: deps.mailAdapter ?? createMailAdapter(getEnv()),
    });

  if (dispatchPort) {
    const verifyUrl = `${getAppUrl(deps)}/legal/privacy-requests?verifyToken=${encodeURIComponent(rawToken)}`;
    await dispatchPort.sendTemplatedEmailNow({
      eventType: "legal.privacy_request.verify.v1",
      to: emailLower,
      locale: effectiveLocale,
      idempotencyKey: `privacy-verify:${reqRow.publicId}`,
      variables: {
        requestPublicId: reqRow.publicId,
        verifyActionUrl: verifyUrl,
        expiresAtFormatted: expiresAt.toISOString(),
      },
    });
  }

  return {
    request: toPublicView(reqRow),
    emailVerificationSent: true,
  };
}

export async function verifyPublicPrivacyRequestToken(
  deps: PrivacyDeps,
  rawToken: string
): Promise<{ request: PublicPrivacyRequestView; trackingReceiptCode: string }> {
  const token = rawToken.trim();
  if (token.length < 16) {
    throw new LegalError("INVALID_OR_EXPIRED_TOKEN", 400, "隐私请求核验链接无效或已过期");
  }
  const tokenHash = hashSecretToken(token);
  const now = (deps.clock ?? systemClock).now();
  const nextReceipt = generateOpaqueToken(20);
  const nextReceiptHash = hashSecretToken(nextReceipt);

  const updated = await deps.db
    .update(privacyRequests)
    .set({
      status: "submitted",
      verifiedAt: now,
      verificationTokenHash: nextReceiptHash,
      verificationExpiresAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(privacyRequests.verificationTokenHash, tokenHash),
        eq(privacyRequests.status, "identity_verification_pending"),
        isNull(privacyRequests.verifiedAt),
        gt(privacyRequests.verificationExpiresAt, now)
      )
    )
    .returning();

  const reqRow = updated[0];
  if (!reqRow) {
    throw new LegalError("INVALID_OR_EXPIRED_TOKEN", 400, "隐私请求核验链接无效、已过期或已使用");
  }

  return {
    request: toPublicView(reqRow),
    trackingReceiptCode: nextReceipt,
  };
}

export async function lookupPublicPrivacyRequestByReceipt(
  db: Database,
  input: { requestPublicId: string; receiptCode: string }
): Promise<PublicPrivacyRequestView> {
  const receiptHash = hashSecretToken(input.receiptCode.trim());
  const rows = await db
    .select()
    .from(privacyRequests)
    .where(
      and(
        eq(privacyRequests.publicId, input.requestPublicId.trim()),
        eq(privacyRequests.verificationTokenHash, receiptHash)
      )
    )
    .limit(1);

  if (!rows[0]) {
    throw new LegalError("PRIVACY_REQUEST_NOT_FOUND", 404, "未找到对应的隐私请求或跟踪凭据无效");
  }
  return toPublicView(rows[0]);
}

/**
 * Worker 异步完成隐私导出包脱敏入库（由 src/worker/jobs.ts 聚合各模块允许个人数据并调用此方法固化）。
 */
export async function completePrivacyExportJob(
  deps: PrivacyDeps,
  input: {
    requestPublicId: string;
    accountId: number;
    rawBundle: Record<string, unknown>;
  }
): Promise<{ exportPublicId: string; sha256: string; status: "ready" }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ttlHours = deps.exportTtlHours ?? 72;
  const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);

  const sanitized = sanitizePrivacyExportData(input.rawBundle);
  const serialized = JSON.stringify(sanitized, null, 2);
  const sha256 = crypto.createHash("sha256").update(serialized, "utf8").digest("hex");

  const result = await deps.db.transaction(async (tx) => {
    const reqRows = await tx
      .select()
      .from(privacyRequests)
      .where(
        and(
          eq(privacyRequests.publicId, input.requestPublicId),
          eq(privacyRequests.requesterAccountId, input.accountId)
        )
      )
      .for("update")
      .limit(1);

    const reqRow = reqRows[0];
    if (!reqRow) {
      throw new LegalError("PRIVACY_REQUEST_NOT_FOUND", 404, "隐私导出请求不存在");
    }

    const updatedJob = await tx
      .update(privacyExportJobs)
      .set({
        status: "ready",
        bundleJson: serialized,
        bundleSha256: sha256,
        expiresAt,
        updatedAt: now,
      })
      .where(eq(privacyExportJobs.privacyRequestId, reqRow.id))
      .returning();

    const job = updatedJob[0]!;
    await tx
      .update(privacyRequests)
      .set({
        status: "completed",
        resolutionSummary:
          reqRow.resolutionSummary || "个人数据脱敏导出包已生成，可通过受保护认证会话下载。",
        completedAt: sql`COALESCE(${privacyRequests.completedAt}, ${now})`,
        updatedAt: now,
      })
      .where(eq(privacyRequests.id, reqRow.id));

    return { reqRow, job };
  });

  // 闭合事项 B：仅在当前账户绑定邮箱仍允许外发时投递 #55 导出就绪邮件
  const contact = await getAccountEmailContactForNotification(deps.db, input.accountId);
  const contactEmailLower = contact?.email?.trim().toLowerCase() ?? null;
  if (contactEmailLower && contact) {
    const allowed = await evaluateEmailDomainAllowance(
      { db: deps.db, redis: deps.redis ?? getRedis(), clock },
      contactEmailLower,
      { expectEmailAddress: true }
    );
    if (allowed.allowed) {
      await enqueueOutboxEvent(deps.db, {
        eventType: "legal.privacy_export.ready.v1",
        idempotencyKey: `privacy-export-ready:${result.reqRow.publicId}`,
        payload: {
          eventType: "legal.privacy_export.ready.v1",
          idempotencyKey: `privacy-export-ready:${result.reqRow.publicId}`,
          to: contactEmailLower,
          recipientAccountId: input.accountId,
          locale: result.reqRow.locale,
          timeZone: contact.timeZone,
          variables: {
            requestPublicId: result.reqRow.publicId,
            exportDownloadUrl: `${getAppUrl(deps)}/legal/privacy-requests`,
            linkExpiresAtFormatted: expiresAt.toISOString(),
          },
        },
        clock,
      });
    }
  }

  return {
    exportPublicId: result.job.publicId,
    sha256,
    status: "ready",
  };
}

export async function downloadPrivacyExportBundle(
  deps: Pick<PrivacyDeps, "db" | "redis" | "clock">,
  input: {
    accountId: number;
    sessionPublicId: string;
    requestPublicId: string;
  }
): Promise<{
  requestPublicId: string;
  bundleSha256: string;
  expiresAt: string;
  bundle: unknown;
}> {
  const reauthed = await isSessionReauthenticated(
    { redis: deps.redis ?? getRedis() },
    input.sessionPublicId
  );
  if (!reauthed) {
    throw new LegalError(
      "REAUTH_REQUIRED",
      403,
      "下载个人数据导出包前请先完成身份重新验证"
    );
  }

  const now = (deps.clock ?? systemClock).now();
  const rows = await deps.db
    .select({
      reqId: privacyRequests.id,
      reqPublicId: privacyRequests.publicId,
      jobId: privacyExportJobs.id,
      jobStatus: privacyExportJobs.status,
      bundleJson: privacyExportJobs.bundleJson,
      bundleSha256: privacyExportJobs.bundleSha256,
      expiresAt: privacyExportJobs.expiresAt,
    })
    .from(privacyRequests)
    .innerJoin(privacyExportJobs, eq(privacyExportJobs.privacyRequestId, privacyRequests.id))
    .where(
      and(
        eq(privacyRequests.publicId, input.requestPublicId),
        eq(privacyRequests.requesterAccountId, input.accountId)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new LegalError("PRIVACY_REQUEST_NOT_FOUND", 404, "未找到对应的隐私导出请求");
  }
  if (row.jobStatus !== "ready" || !row.bundleJson || !row.bundleSha256) {
    throw new LegalError("PRIVACY_EXPORT_NOT_READY", 409, "导出包尚未生成完成或已失效");
  }
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
    throw new LegalError("PRIVACY_EXPORT_EXPIRED", 410, "该导出包下载通道已过期");
  }

  await deps.db
    .update(privacyExportJobs)
    .set({ downloadedAt: now, updatedAt: now })
    .where(eq(privacyExportJobs.id, row.jobId));

  return {
    requestPublicId: row.reqPublicId,
    bundleSha256: row.bundleSha256,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : now.toISOString(),
    bundle: JSON.parse(row.bundleJson) as unknown,
  };
}

export async function adminListPrivacyRequests(
  db: Database,
  limit = 100
): Promise<AdminPrivacyRequestView[]> {
  const rows = await db
    .select()
    .from(privacyRequests)
    .orderBy(desc(privacyRequests.createdAt))
    .limit(limit);

  if (rows.length === 0) return [];
  const jobs = await db.select().from(privacyExportJobs);
  const jobByReqId = new Map(jobs.map((j) => [j.privacyRequestId, j] as const));
  return rows.map((r) => toAdminView(r, jobByReqId.get(r.id) ?? null));
}

export async function adminUpdatePrivacyRequest(
  deps: PrivacyDeps,
  input: {
    requestPublicId: string;
    status: PrivacyRequestStatus;
    deliveryChannel?: PrivacyDeliveryChannel;
    resolutionSummary?: string;
    internalNotes?: string;
  }
): Promise<{
  previousStatus: PrivacyRequestStatus;
  current: AdminPrivacyRequestView;
  erasureExecuted: boolean;
}> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const txResult = await deps.db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(privacyRequests)
      .where(eq(privacyRequests.publicId, input.requestPublicId))
      .for("update")
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new LegalError("PRIVACY_REQUEST_NOT_FOUND", 404, "对应隐私请求不存在");
    }

    const updatedRows = await tx
      .update(privacyRequests)
      .set({
        status: input.status,
        deliveryChannel: input.deliveryChannel ?? existing.deliveryChannel,
        resolutionSummary:
          input.resolutionSummary !== undefined
            ? input.resolutionSummary.trim().slice(0, 2000)
            : existing.resolutionSummary,
        internalNotes:
          input.internalNotes !== undefined
            ? input.internalNotes.trim().slice(0, 2000)
            : existing.internalNotes,
        completedAt:
          input.status === "completed" || input.status === "rejected"
            ? existing.completedAt ?? now
            : existing.completedAt,
        updatedAt: now,
      })
      .where(eq(privacyRequests.id, existing.id))
      .returning();

    return {
      previousStatus: existing.status as PrivacyRequestStatus,
      updated: updatedRows[0]!,
    };
  });

  let erasureExecuted = false;
  let emailSnapshotForErasure: { emailLower: string; locale: string; timeZone: string } | null =
    null;

  if (
    txResult.updated.requestType === "erasure" &&
    input.status === "completed" &&
    txResult.updated.requesterAccountId
  ) {
    const anon = await anonymizeAccountByPrivacyRequest(
      { db: deps.db, redis: deps.redis ?? getRedis(), clock },
      { accountId: txResult.updated.requesterAccountId }
    );
    erasureExecuted = anon.anonymized;
    emailSnapshotForErasure = anon.emailSnapshot;
  }

  // 检查合法白名单决定是否外发通知（#54 / #57 / #58 / #59），失白名单域绝不发信
  const accountId = txResult.updated.requesterAccountId;
  const targetEmail =
    emailSnapshotForErasure?.emailLower ??
    (accountId
      ? (await getAccountEmailContactForNotification(deps.db, accountId))?.email
          ?.trim()
          .toLowerCase() ?? null
      : null);
  const timeZone = emailSnapshotForErasure?.timeZone ?? "Asia/Shanghai";

  if (targetEmail) {
    const allowDecision = await evaluateEmailDomainAllowance(
      { db: deps.db, redis: deps.redis ?? getRedis(), clock },
      targetEmail,
      { expectEmailAddress: true }
    );
    if (allowDecision.allowed) {
      if (txResult.updated.requestType === "erasure" && input.status === "completed") {
        await enqueueOutboxEvent(deps.db, {
          eventType: "legal.account_deletion.completed.v1",
          idempotencyKey: `privacy-erasure-done:${txResult.updated.publicId}`,
          payload: {
            eventType: "legal.account_deletion.completed.v1",
            idempotencyKey: `privacy-erasure-done:${txResult.updated.publicId}`,
            to: targetEmail,
            recipientAccountId: accountId ?? null,
            locale: txResult.updated.locale,
            timeZone,
            variables: {
              requestPublicId: txResult.updated.publicId,
              completedAtFormatted: now.toISOString(),
              retentionNoticeSummary:
                txResult.updated.resolutionSummary ||
                "除适用法律法规及交易审计必须保留的脱敏记录外，个人资料已完成清除或匿名化处理。",
            },
          },
          clock,
        });
      } else if (input.status === "completed") {
        await enqueueOutboxEvent(deps.db, {
          eventType: "legal.privacy_request.completed.v1",
          idempotencyKey: `privacy-done:${txResult.updated.publicId}`,
          payload: {
            eventType: "legal.privacy_request.completed.v1",
            idempotencyKey: `privacy-done:${txResult.updated.publicId}`,
            to: targetEmail,
            recipientAccountId: accountId ?? null,
            locale: txResult.updated.locale,
            timeZone,
            variables: {
              requestPublicId: txResult.updated.publicId,
              outcomeSummary: txResult.updated.resolutionSummary || "已完成处置",
              completedAtFormatted: now.toISOString(),
            },
          },
          clock,
        });
      } else if (input.status === "rejected") {
        await enqueueOutboxEvent(deps.db, {
          eventType: "legal.privacy_request.rejected.v1",
          idempotencyKey: `privacy-rej:${txResult.updated.publicId}`,
          payload: {
            eventType: "legal.privacy_request.rejected.v1",
            idempotencyKey: `privacy-rej:${txResult.updated.publicId}`,
            to: targetEmail,
            recipientAccountId: accountId ?? null,
            locale: txResult.updated.locale,
            timeZone,
            variables: {
              requestPublicId: txResult.updated.publicId,
              reasonSummary: txResult.updated.resolutionSummary || "不符合法定受理要件",
              appealOrContactUrl: `${getAppUrl(deps)}/legal/privacy-requests`,
            },
          },
          clock,
        });
      } else {
        await enqueueOutboxEvent(deps.db, {
          eventType: "legal.privacy_request.updated.v1",
          idempotencyKey: `privacy-upd:${txResult.updated.publicId}:${input.status}:${now.getTime()}`,
          payload: {
            eventType: "legal.privacy_request.updated.v1",
            idempotencyKey: `privacy-upd:${txResult.updated.publicId}:${input.status}:${now.getTime()}`,
            to: targetEmail,
            recipientAccountId: accountId ?? null,
            locale: txResult.updated.locale,
            timeZone,
            variables: {
              requestPublicId: txResult.updated.publicId,
              statusLabel: getStatusLabel(input.status),
              updatedAtFormatted: now.toISOString(),
              privacyCenterUrl: `${getAppUrl(deps)}/legal/privacy-requests`,
            },
          },
          clock,
        });
      }
    }
  }

  return {
    previousStatus: txResult.previousStatus,
    current: toAdminView(txResult.updated),
    erasureExecuted,
  };
}

export async function listRetentionRules(db: Database) {
  return db.select().from(retentionRules);
}
