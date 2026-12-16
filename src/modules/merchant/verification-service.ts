import crypto from "node:crypto";
import { and, desc, eq, inArray, isNull, lte, ne, or } from "drizzle-orm";
import type Redis from "ioredis";
import {
  evaluateEmailDomainAllowance,
  getAccountEmailContactForNotification,
} from "@/modules/identity";
import {
  assertJurisdictionAllowed,
  assertRequiredLegalAcceptances,
} from "@/modules/legal";
import type { ObjectStorageAdapter } from "@/shared/adapters/object-storage";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { enqueueOutboxEvent } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  privateAdminChannel,
  privateMerchantChannel,
  privateUserChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { getRedis } from "@/shared/redis";
import { MerchantError } from "./errors";
import {
  createPrivateEvidenceStorageAdapter,
  decryptEvidenceBytes,
  detectAllowedEvidenceMimeType,
  encryptEvidenceBytes,
} from "./evidence-storage";
import {
  individualMerchantIdentities,
  merchantApplications,
  merchantEvidenceAccessLogs,
  merchantEvidences,
  merchantMemberships,
  merchants,
  merchantStatusHistory,
  merchantVerificationCases,
} from "./schema";
import {
  assertMerchantRole,
  getMerchantByPublicIdOrSlug,
  type MerchantOperatingStatus,
} from "./service";

export const MERCHANT_EXPIRING_SCAN_JOB_NAME = "merchant.verification.expiring_scan" as const;
export const MERCHANT_EXPIRE_SCAN_JOB_NAME = "merchant.verification.expire_scan" as const;
export const MERCHANT_EVIDENCE_PURGE_JOB_NAME = "merchant.evidence.purge_expired" as const;

export type MerchantApplicationStatus =
  | "Draft"
  | "Submitted"
  | "UnderReview"
  | "NeedsInformation"
  | "Verified"
  | "Rejected";

export type MerchantVerificationDecision =
  | "under_review"
  | "needs_information"
  | "verified"
  | "rejected";

export interface MerchantVerificationDeps {
  db: Database;
  redis?: Redis;
  clock?: Clock;
  appUrl?: string;
  evidenceStorage?: ObjectStorageAdapter;
  evidenceEncryptionKey?: string;
  verificationValidityDays?: number;
  expiringReminderDays?: number;
  evidenceRetentionDays?: number;
}

export interface MerchantApplicationView {
  publicId: string;
  merchantPublicId: string;
  merchantDisplayName: string;
  merchantSlug: string;
  merchantType: string;
  operatingStatus: MerchantOperatingStatus;
  status: MerchantApplicationStatus;
  submittedJurisdiction: string | null;
  summaryNote: string;
  rejectionReason: string;
  allowReapply: boolean;
  evidenceCount: number;
  submittedAt: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantEvidenceMetaView {
  publicId: string;
  applicationPublicId: string;
  evidenceType: string;
  mimeType: string;
  sizeBytes: number;
  ciphertextSha256: string;
  retentionUntil: string;
  purgedAt: string | null;
  createdAt: string;
}

function getAppUrl(deps: Pick<MerchantVerificationDeps, "appUrl">): string {
  return (deps.appUrl ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

async function getOrCreateDraftApplication(
  deps: MerchantVerificationDeps,
  merchant: typeof merchants.$inferSelect,
  actorAccountId: number,
  now: Date
): Promise<typeof merchantApplications.$inferSelect> {
  const existing = await deps.db
    .select()
    .from(merchantApplications)
    .where(
      and(
        eq(merchantApplications.merchantId, merchant.id),
        inArray(merchantApplications.status, ["Draft", "NeedsInformation"])
      )
    )
    .orderBy(desc(merchantApplications.createdAt))
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  return withPublicIdCollisionRetry(async (publicId) => {
    const inserted = await deps.db
      .insert(merchantApplications)
      .values({
        publicId,
        merchantId: merchant.id,
        applicantAccountId: actorAccountId,
        merchantType: merchant.merchantType,
        status: "Draft",
        submittedJurisdiction:
          merchant.registrationCountryCode ?? merchant.verificationCountryCode ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return inserted[0]!;
  });
}

async function notifyMerchantOwners(
  deps: Pick<MerchantVerificationDeps, "db" | "redis" | "clock">,
  merchantId: number,
  eventType: string,
  idempotencyBase: string,
  buildVariables: (ownerUsername: string) => Record<string, string | number | boolean>
): Promise<void> {
  const clock = deps.clock ?? systemClock;
  const owners = await deps.db
    .select({ accountId: merchantMemberships.accountId })
    .from(merchantMemberships)
    .where(
      and(
        eq(merchantMemberships.merchantId, merchantId),
        eq(merchantMemberships.role, "owner"),
        eq(merchantMemberships.status, "active")
      )
    );

  for (const owner of owners) {
    const contact = await getAccountEmailContactForNotification(deps.db, owner.accountId);
    const to = contact?.email?.trim().toLowerCase();
    if (!to || !contact) continue;
    const allowed = await evaluateEmailDomainAllowance(
      { db: deps.db, redis: deps.redis ?? getRedis(), clock },
      to,
      { expectEmailAddress: true }
    );
    if (!allowed.allowed) continue;

    await enqueueOutboxEvent(deps.db, {
      eventType,
      idempotencyKey: `${idempotencyBase}:${owner.accountId}`,
      payload: {
        eventType,
        idempotencyKey: `${idempotencyBase}:${owner.accountId}`,
        to,
        recipientAccountId: owner.accountId,
        locale: contact.locale,
        timeZone: contact.timeZone,
        variables: buildVariables(contact.username),
      },
      clock,
    });
  }
}

/**
 * 商家 Owner 上传认证私有敏件（V2-T10）：
 * - 校验仅 Owner 允许上传；
 * - 校验 Magic Bytes，严禁 SVG/HTML；
 * - AES-256-GCM 加密后写入与 V1 公开媒体完全隔离的私有存储空间，绝不生成公开 CDN URL。
 */
export async function uploadMerchantEvidence(
  deps: MerchantVerificationDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    evidenceType: "business_license" | "tax_registration" | "identity_supplement" | "other";
    bytes: Uint8Array;
  }
): Promise<MerchantEvidenceMetaView> {
  const { merchant } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner"],
  });

  if (merchant.operatingStatus === "suspended") {
    throw new MerchantError(
      "MERCHANT_SUSPENDED",
      409,
      "商家主体已被平台暂停，禁止提交新的认证材料"
    );
  }

  const env = getEnv();
  const mimeType = detectAllowedEvidenceMimeType(input.bytes);
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const app = await getOrCreateDraftApplication(deps, merchant, input.actorAccountId, now);

  const encKey = deps.evidenceEncryptionKey ?? env.MERCHANT_EVIDENCE_ENCRYPTION_KEY;
  const encrypted = encryptEvidenceBytes(input.bytes, encKey);
  const objectKey = `private-evidence/${merchant.publicId}/${app.publicId}/${crypto.randomBytes(16).toString("hex")}.enc`;
  const storage = deps.evidenceStorage ?? createPrivateEvidenceStorageAdapter(env);

  await storage.putObject({
    key: objectKey,
    body: encrypted.ciphertext,
    contentType: "application/octet-stream",
    cacheControl: "private, no-store",
  });

  const retentionDays = deps.evidenceRetentionDays ?? env.MERCHANT_EVIDENCE_RETENTION_DAYS;
  const retentionUntil = new Date(now.getTime() + retentionDays * 24 * 60 * 60 * 1000);

  const row = await withPublicIdCollisionRetry(async (publicId) => {
    const inserted = await deps.db
      .insert(merchantEvidences)
      .values({
        publicId,
        merchantId: merchant.id,
        applicationId: app.id,
        uploadedByAccountId: input.actorAccountId,
        evidenceType: input.evidenceType,
        bucketScope: "private_evidence",
        objectKey,
        mimeType,
        sizeBytes: input.bytes.byteLength,
        ciphertextSha256: encrypted.ciphertextSha256,
        ivHex: encrypted.ivHex,
        authTagHex: encrypted.authTagHex,
        retentionUntil,
        createdAt: now,
      })
      .returning();
    return inserted[0]!;
  });

  return {
    publicId: row.publicId,
    applicationPublicId: app.publicId,
    evidenceType: row.evidenceType,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    ciphertextSha256: row.ciphertextSha256,
    retentionUntil: row.retentionUntil.toISOString(),
    purgedAt: null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * 提交（或补充材料后重提）商家认证申请（#11）：
 * `Draft -> Submitted` 或 `NeedsInformation -> Submitted`。
 */
export async function submitMerchantApplication(
  deps: MerchantVerificationDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    summaryNote?: string;
    jurisdictionCountryCode?: string | null;
    auxiliaryIpCountryCode?: string | null;
  }
): Promise<MerchantApplicationView> {
  const { merchant } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner"],
  });

  if (merchant.operatingStatus === "suspended") {
    throw new MerchantError("MERCHANT_SUSPENDED", 409, "商家主体已被暂停，无法提交认证审核");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  await assertRequiredLegalAcceptances(deps.db, input.actorAccountId, "merchant_onboarding", {
    merchantId: merchant.id,
    clock,
  });

  const targetCountry =
    input.jurisdictionCountryCode?.trim().toUpperCase() ||
    merchant.registrationCountryCode ||
    merchant.verificationCountryCode ||
    null;

  await assertJurisdictionAllowed(deps.db, {
    capability:
      merchant.merchantType === "individual" ? "individual_merchant" : "business_merchant",
    accountResidenceCountryCode: targetCountry,
    merchantRegistrationCountryCode: targetCountry,
    identityDocumentCountryCode: targetCountry,
    auxiliaryIpCountryCode: input.auxiliaryIpCountryCode ?? null,
  });

  const app = await deps.db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(merchantApplications)
      .where(
        and(
          eq(merchantApplications.merchantId, merchant.id),
          inArray(merchantApplications.status, ["Draft", "NeedsInformation"])
        )
      )
      .orderBy(desc(merchantApplications.createdAt))
      .limit(1);

    const targetApp = existingRows[0];
    if (targetApp) {
      const updated = await tx
        .update(merchantApplications)
        .set({
          status: "Submitted",
          submittedJurisdiction: targetCountry,
          summaryNote:
            input.summaryNote !== undefined
              ? input.summaryNote.trim().slice(0, 2000)
              : targetApp.summaryNote,
          submittedAt: targetApp.submittedAt ?? now,
          updatedAt: now,
        })
        .where(eq(merchantApplications.id, targetApp.id))
        .returning();
      return updated[0]!;
    }

    // 检查是否已有被拒且 allowReapply = false 的终态阻断
    const latestRejected = await tx
      .select()
      .from(merchantApplications)
      .where(eq(merchantApplications.merchantId, merchant.id))
      .orderBy(desc(merchantApplications.createdAt))
      .limit(1);
    if (
      latestRejected[0] &&
      (latestRejected[0].status === "Submitted" || latestRejected[0].status === "UnderReview")
    ) {
      throw new MerchantError(
        "APPLICATION_ALREADY_IN_REVIEW",
        409,
        "当前已有认证申请正在受理或审核中，请勿重复提交"
      );
    }
    if (latestRejected[0]?.status === "Rejected" && !latestRejected[0].allowReapply) {
      throw new MerchantError(
        "APPLICATION_REAPPLY_FORBIDDEN",
        403,
        "此商家认证申请已被拒绝且平台限制重新提交"
      );
    }

    return withPublicIdCollisionRetry(async (publicId) => {
      const inserted = await tx
        .insert(merchantApplications)
        .values({
          publicId,
          merchantId: merchant.id,
          applicantAccountId: input.actorAccountId,
          merchantType: merchant.merchantType,
          status: "Submitted",
          submittedJurisdiction: targetCountry,
          summaryNote: (input.summaryNote ?? "").trim().slice(0, 2000),
          submittedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted[0]!;
    });
  });

  await notifyMerchantOwners(
    deps,
    merchant.id,
    "merchant.application.submitted.v1",
    `merch-app-sub:${app.publicId}:${now.getTime()}`,
    () => ({
      merchantDisplayName: merchant.displayName,
      merchantType: merchant.merchantType,
      applicationPublicId: app.publicId,
      merchantCenterUrl: `${getAppUrl(deps)}/merchants/${encodeURIComponent(merchant.slug)}/manage`,
    })
  );

  const evidences = await deps.db
    .select({ id: merchantEvidences.id })
    .from(merchantEvidences)
    .where(eq(merchantEvidences.applicationId, app.id));

  await Promise.all([
    publishRealtimeEvent(
      [privateMerchantChannel(merchant.id), privateUserChannel(input.actorAccountId)],
      "merchant.updated",
      "merchant",
      {
        merchantPublicId: merchant.publicId,
        action: "application_submitted",
        applicationPublicId: app.publicId,
      },
      deps.redis
    ),
    publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
      queue: "merchants",
      action: "application_submitted",
      merchantPublicId: merchant.publicId,
    }),
  ]);

  return {
    publicId: app.publicId,
    merchantPublicId: merchant.publicId,
    merchantDisplayName: merchant.displayName,
    merchantSlug: merchant.slug,
    merchantType: app.merchantType,
    operatingStatus: merchant.operatingStatus as MerchantOperatingStatus,
    status: app.status as MerchantApplicationStatus,
    submittedJurisdiction: app.submittedJurisdiction,
    summaryNote: app.summaryNote,
    rejectionReason: app.rejectionReason,
    allowReapply: app.allowReapply,
    evidenceCount: evidences.length,
    submittedAt: app.submittedAt ? app.submittedAt.toISOString() : null,
    decidedAt: app.decidedAt ? app.decidedAt.toISOString() : null,
    createdAt: app.createdAt.toISOString(),
    updatedAt: app.updatedAt.toISOString(),
  };
}

/**
 * 商家 Owner 主动退出经营（Withdrawn，#18）：
 * - 立即禁止继续发帖或接收新意向；
 * - 不删除既有历史档案与存量交易记录；
 * - 发布领域事件 `merchant.status.changed.v1` 供下游监听。
 */
export async function withdrawMerchantVerification(
  deps: MerchantVerificationDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    reason: string;
  }
): Promise<{ merchantPublicId: string; operatingStatus: "withdrawn" }> {
  const { merchant } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner"],
  });

  if (merchant.operatingStatus === "suspended") {
    throw new MerchantError(
      "MERCHANT_SUSPENDED",
      409,
      "处于平台暂停（Suspended）状态的商家不可直接通过主动退出绕过冻结约束"
    );
  }
  if (merchant.operatingStatus === "withdrawn") {
    await publishRealtimeEvent(
    [privateMerchantChannel(merchant.id), privateUserChannel(input.actorAccountId)],
    "merchant.updated",
    "merchant",
    {
      merchantPublicId: merchant.publicId,
      action: "withdrawn",
      operatingStatus: "withdrawn",
    },
    deps.redis
  );

  return { merchantPublicId: merchant.publicId, operatingStatus: "withdrawn" };
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const cleanReason = input.reason.trim() || "商家 Owner 主动退出认证";

  await deps.db.transaction(async (tx) => {
    await tx
      .update(merchants)
      .set({
        operatingStatus: "withdrawn",
        badgeScope: "none",
        updatedAt: now,
      })
      .where(eq(merchants.id, merchant.id));

    await withPublicIdCollisionRetry(async (histPublicId) => {
      await tx.insert(merchantStatusHistory).values({
        publicId: histPublicId,
        merchantId: merchant.id,
        fromStatus: merchant.operatingStatus,
        toStatus: "withdrawn",
        actorAccountId: input.actorAccountId,
        reason: cleanReason,
        createdAt: now,
      });
    });

    await enqueueOutboxEvent(tx, {
      eventType: "merchant.status.changed.v1",
      idempotencyKey: `merch-status-chg:${merchant.publicId}:withdrawn:${now.getTime()}`,
      payload: {
        eventType: "merchant.status.changed.v1",
        merchantId: merchant.id,
        merchantPublicId: merchant.publicId,
        action: "withdrawn",
        fromStatus: merchant.operatingStatus,
        toStatus: "withdrawn",
        changedAt: now.toISOString(),
      },
      clock,
    });
  });

  await notifyMerchantOwners(
    deps,
    merchant.id,
    "merchant.status.withdrawn.v1",
    `merch-withdrawn:${merchant.publicId}:${now.getTime()}`,
    () => ({
      merchantDisplayName: merchant.displayName,
      withdrawnAtFormatted: now.toISOString(),
      merchantCenterUrl: `${getAppUrl(deps)}/merchants/${encodeURIComponent(merchant.slug)}/manage`,
    })
  );

  await publishRealtimeEvent(
    [privateMerchantChannel(merchant.id), privateUserChannel(input.actorAccountId)],
    "merchant.updated",
    "merchant",
    {
      merchantPublicId: merchant.publicId,
      action: "withdrawn",
      operatingStatus: "withdrawn",
    },
    deps.redis
  );

  return { merchantPublicId: merchant.publicId, operatingStatus: "withdrawn" };
}

export async function adminListMerchantApplications(
  db: Database,
  limit = 100
): Promise<MerchantApplicationView[]> {
  const rows = await db
    .select({
      app: merchantApplications,
      merchant: merchants,
    })
    .from(merchantApplications)
    .innerJoin(merchants, eq(merchants.id, merchantApplications.merchantId))
    .orderBy(desc(merchantApplications.updatedAt))
    .limit(limit);

  const appIds = rows.map((r) => r.app.id);
  const evRows =
    appIds.length > 0
      ? await db
          .select({ applicationId: merchantEvidences.applicationId })
          .from(merchantEvidences)
          .where(inArray(merchantEvidences.applicationId, appIds))
      : [];
  const countMap = new Map<number, number>();
  for (const e of evRows) {
    countMap.set(e.applicationId, (countMap.get(e.applicationId) ?? 0) + 1);
  }

  return rows.map((r) => ({
    publicId: r.app.publicId,
    merchantPublicId: r.merchant.publicId,
    merchantDisplayName: r.merchant.displayName,
    merchantSlug: r.merchant.slug,
    merchantType: r.app.merchantType,
    operatingStatus: r.merchant.operatingStatus as MerchantOperatingStatus,
    status: r.app.status as MerchantApplicationStatus,
    submittedJurisdiction: r.app.submittedJurisdiction,
    summaryNote: r.app.summaryNote,
    rejectionReason: r.app.rejectionReason,
    allowReapply: r.app.allowReapply,
    evidenceCount: countMap.get(r.app.id) ?? 0,
    submittedAt: r.app.submittedAt ? r.app.submittedAt.toISOString() : null,
    decidedAt: r.app.decidedAt ? r.app.decidedAt.toISOString() : null,
    createdAt: r.app.createdAt.toISOString(),
    updatedAt: r.app.updatedAt.toISOString(),
  }));
}

/**
 * Admin 审核商家认证申请（V2-T10）：
 * - `under_review`: Submitted -> UnderReview
 * - `needs_information`: Submitted/UnderReview -> NeedsInformation（发场景 #12）
 * - `verified`: -> Verified + 更新商家 operatingStatus = 'verified'、validUntil、badgeScope（绝不修改 TL！发 #13/#14）
 * - `rejected`: -> Rejected（记录 allowReapply 与 rejectionReason，发 #15，零敏感材料泄露）
 */
export async function adminReviewMerchantApplication(
  deps: MerchantVerificationDeps,
  input: {
    applicationPublicId: string;
    reviewerAccountId: number;
    decision: MerchantVerificationDecision;
    notes: string;
    allowReapply?: boolean;
  }
): Promise<{
  applicationPublicId: string;
  merchantPublicId: string;
  status: MerchantApplicationStatus;
  operatingStatus: MerchantOperatingStatus;
}> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const cleanNotes = input.notes.trim().slice(0, 2000);
  if (cleanNotes.length < 2) {
    throw new MerchantError("INVALID_REVIEW_NOTE", 400, "审核结论或退回说明不少于 2 个字符");
  }

  const env = getEnv();
  const validityDays =
    deps.verificationValidityDays ?? env.MERCHANT_VERIFICATION_VALIDITY_DAYS;
  const validUntil = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000);

  const result = await deps.db.transaction(async (tx) => {
    const appRows = await tx
      .select()
      .from(merchantApplications)
      .where(eq(merchantApplications.publicId, input.applicationPublicId))
      .for("update")
      .limit(1);
    const app = appRows[0];
    if (!app) {
      throw new MerchantError("APPLICATION_NOT_FOUND", 404, "对应商家认证申请不存在");
    }

    const merchRows = await tx
      .select()
      .from(merchants)
      .where(eq(merchants.id, app.merchantId))
      .for("update")
      .limit(1);
    const merchant = merchRows[0]!;

    if (input.decision === "under_review") {
      if (app.status !== "Submitted") {
        throw new MerchantError("INVALID_APPLICATION_STATE", 409, "仅 Submitted 状态可转入 UnderReview");
      }
      await tx
        .update(merchantApplications)
        .set({ status: "UnderReview", reviewerNotes: cleanNotes, updatedAt: now })
        .where(eq(merchantApplications.id, app.id));
    } else if (input.decision === "needs_information") {
      if (!["Submitted", "UnderReview"].includes(app.status)) {
        throw new MerchantError("INVALID_APPLICATION_STATE", 409, "当前状态不允许退回补充材料");
      }
      await tx
        .update(merchantApplications)
        .set({ status: "NeedsInformation", reviewerNotes: cleanNotes, updatedAt: now })
        .where(eq(merchantApplications.id, app.id));
    } else if (input.decision === "verified") {
      if (!["Submitted", "UnderReview"].includes(app.status)) {
        throw new MerchantError("INVALID_APPLICATION_STATE", 409, "仅待审核申请允许核验通过");
      }
      if (merchant.operatingStatus === "suspended") {
        throw new MerchantError("MERCHANT_SUSPENDED", 409, "商家处于平台暂停态，须先解除暂停后方可恢复认证");
      }

      const nextBadgeScope =
        merchant.merchantType === "individual" ? "individual_verified" : "business_verified";

      await tx
        .update(merchantApplications)
        .set({
          status: "Verified",
          reviewerNotes: cleanNotes,
          decidedAt: now,
          updatedAt: now,
        })
        .where(eq(merchantApplications.id, app.id));

      await tx
        .update(merchants)
        .set({
          operatingStatus: "verified",
          badgeScope: nextBadgeScope,
          verifiedAt: merchant.verifiedAt ?? now,
          expiresAt: validUntil,
          expiringReminderForExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(merchants.id, merchant.id));

      await withPublicIdCollisionRetry(async (histPublicId) => {
        await tx.insert(merchantStatusHistory).values({
          publicId: histPublicId,
          merchantId: merchant.id,
          fromStatus: merchant.operatingStatus,
          toStatus: "verified",
          actorAccountId: input.reviewerAccountId,
          reason: `审核通过认证申请 ${app.publicId}：${cleanNotes}`,
          createdAt: now,
        });
      });
    } else {
      if (!["Submitted", "UnderReview"].includes(app.status)) {
        throw new MerchantError("INVALID_APPLICATION_STATE", 409, "仅待审核申请允许做出拒绝决定");
      }
      await tx
        .update(merchantApplications)
        .set({
          status: "Rejected",
          reviewerNotes: cleanNotes,
          rejectionReason: cleanNotes,
          allowReapply: input.allowReapply ?? true,
          decidedAt: now,
          updatedAt: now,
        })
        .where(eq(merchantApplications.id, app.id));
    }

    await withPublicIdCollisionRetry(async (casePublicId) => {
      await tx.insert(merchantVerificationCases).values({
        publicId: casePublicId,
        merchantId: merchant.id,
        applicationId: app.id,
        reviewerAccountId: input.reviewerAccountId,
        decision: input.decision,
        notes: cleanNotes,
        validUntil: input.decision === "verified" ? validUntil : null,
        createdAt: now,
      });
    });

    const nextAppStatus: MerchantApplicationStatus =
      input.decision === "under_review"
        ? "UnderReview"
        : input.decision === "needs_information"
          ? "NeedsInformation"
          : input.decision === "verified"
            ? "Verified"
            : "Rejected";

    const nextOperatingStatus: MerchantOperatingStatus =
      input.decision === "verified"
        ? "verified"
        : (merchant.operatingStatus as MerchantOperatingStatus);

    return {
      app,
      merchant,
      nextAppStatus,
      nextOperatingStatus,
    };
  });

  // 触发相应审核通知邮件（#12 / #13 / #14 / #15）
  if (input.decision === "needs_information") {
    await notifyMerchantOwners(
      deps,
      result.merchant.id,
      "merchant.application.needs_info.v1",
      `merch-app-needsinfo:${result.app.publicId}:${now.getTime()}`,
      () => ({
        merchantDisplayName: result.merchant.displayName,
        applicationPublicId: result.app.publicId,
        actionSummary: cleanNotes,
        merchantCenterUrl: `${getAppUrl(deps)}/merchants/${encodeURIComponent(result.merchant.slug)}/manage`,
      })
    );
  } else if (input.decision === "verified") {
    const eventType =
      result.merchant.merchantType === "individual"
        ? "merchant.verification.approved.individual.v1"
        : "merchant.verification.approved.business.v1";
    await notifyMerchantOwners(
      deps,
      result.merchant.id,
      eventType,
      `merch-app-verified:${result.app.publicId}`,
      () => ({
        merchantDisplayName: result.merchant.displayName,
        verifiedAtFormatted: now.toISOString(),
        expiresAtFormatted: validUntil.toISOString(),
        merchantProfileUrl: `${getAppUrl(deps)}/merchants/${encodeURIComponent(result.merchant.slug)}`,
      })
    );
  } else if (input.decision === "rejected") {
    await notifyMerchantOwners(
      deps,
      result.merchant.id,
      "merchant.application.rejected.v1",
      `merch-app-rejected:${result.app.publicId}`,
      () => ({
        merchantDisplayName: result.merchant.displayName,
        applicationPublicId: result.app.publicId,
        rejectionReasonSummary: cleanNotes,
        canReapply: input.allowReapply ?? true,
        merchantCenterUrl: `${getAppUrl(deps)}/merchants/${encodeURIComponent(result.merchant.slug)}/manage`,
      })
    );
  }

  await Promise.all([
    publishRealtimeEvent(
      privateMerchantChannel(result.merchant.id),
      "merchant.updated",
      "merchant",
      {
        merchantPublicId: result.merchant.publicId,
        action: "application_reviewed",
        status: result.nextAppStatus,
        operatingStatus: result.nextOperatingStatus,
      },
      deps.redis
    ),
    publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
      queue: "merchants",
      action: "application_reviewed",
      merchantPublicId: result.merchant.publicId,
    }),
  ]);

  return {
    applicationPublicId: result.app.publicId,
    merchantPublicId: result.merchant.publicId,
    status: result.nextAppStatus,
    operatingStatus: result.nextOperatingStatus,
  };
}

/**
 * Admin 短时查阅私有加密认证敏件：强制审计落库，解密并校验完整 SHA-256 认证标签。
 */
export async function adminReadMerchantEvidence(
  deps: MerchantVerificationDeps,
  input: {
    evidencePublicId: string;
    adminAccountId: number;
    reason: string;
  }
): Promise<{
  publicId: string;
  evidenceType: string;
  mimeType: string;
  sizeBytes: number;
  bytes: Uint8Array;
}> {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 3) {
    throw new MerchantError("INVALID_ACCESS_REASON", 400, "查阅私有认证敏件必须填写具体审核理由");
  }

  const rows = await deps.db
    .select()
    .from(merchantEvidences)
    .where(eq(merchantEvidences.publicId, input.evidencePublicId.trim()))
    .limit(1);
  const ev = rows[0];
  if (!ev) {
    throw new MerchantError("EVIDENCE_NOT_FOUND", 404, "对应认证材料不存在");
  }
  if (ev.purgedAt) {
    throw new MerchantError("EVIDENCE_PURGED", 410, "该认证材料已超过法定留存期并完成物理清理");
  }

  const env = getEnv();
  const storage = deps.evidenceStorage ?? createPrivateEvidenceStorageAdapter(env);
  const ciphertext = await storage.getObject(ev.objectKey);
  if (!ciphertext) {
    throw new MerchantError("EVIDENCE_OBJECT_MISSING", 404, "隔离私有桶中未找到对应加密对象");
  }

  const plaintext = decryptEvidenceBytes(
    {
      ciphertext,
      ivHex: ev.ivHex,
      authTagHex: ev.authTagHex,
    },
    deps.evidenceEncryptionKey ?? env.MERCHANT_EVIDENCE_ENCRYPTION_KEY
  );

  const now = (deps.clock ?? systemClock).now();
  await withPublicIdCollisionRetry(async (accessPublicId) => {
    await deps.db.insert(merchantEvidenceAccessLogs).values({
      publicId: accessPublicId,
      evidenceId: ev.id,
      actorAccountId: input.adminAccountId,
      accessReason: cleanReason,
      accessedAt: now,
    });
  });

  return {
    publicId: ev.publicId,
    evidenceType: ev.evidenceType,
    mimeType: ev.mimeType,
    sizeBytes: ev.sizeBytes,
    bytes: plaintext,
  };
}

/**
 * Admin 强制变更商家经营态（如置为 Suspended）：
 * - 若为个人商家转入 Suspended，同步将 individual_merchant_identities.identity_status 标为 suspended_blocked，
 *   防止自然人换号重新申请；
 * - 写入不可篡改状态历史并发送 #19 邮件 + 领域事件 `merchant.status.changed.v1`。
 */
export async function adminSetMerchantOperatingStatus(
  deps: MerchantVerificationDeps,
  input: {
    merchantPublicIdOrSlug: string;
    adminAccountId: number;
    nextStatus: "verified" | "expired" | "withdrawn" | "suspended";
    reason: string;
  }
): Promise<{
  merchantPublicId: string;
  fromStatus: MerchantOperatingStatus;
  toStatus: MerchantOperatingStatus;
}> {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 3) {
    throw new MerchantError("INVALID_REASON", 400, "变更商家经营状态必须填写审核理由");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const merchant = await getMerchantByPublicIdOrSlug(deps.db, input.merchantPublicIdOrSlug);

  await deps.db.transaction(async (tx) => {
    const nextBadgeScope =
      input.nextStatus === "verified"
        ? merchant.merchantType === "individual"
          ? "individual_verified"
          : "business_verified"
        : "none";

    await tx
      .update(merchants)
      .set({
        operatingStatus: input.nextStatus,
        badgeScope: nextBadgeScope,
        updatedAt: now,
      })
      .where(eq(merchants.id, merchant.id));

    if (input.nextStatus === "suspended" && merchant.merchantType === "individual") {
      await tx
        .update(individualMerchantIdentities)
        .set({ identityStatus: "suspended_blocked", updatedAt: now })
        .where(eq(individualMerchantIdentities.merchantId, merchant.id));
    }

    await withPublicIdCollisionRetry(async (histPublicId) => {
      await tx.insert(merchantStatusHistory).values({
        publicId: histPublicId,
        merchantId: merchant.id,
        fromStatus: merchant.operatingStatus,
        toStatus: input.nextStatus,
        actorAccountId: input.adminAccountId,
        reason: cleanReason,
        createdAt: now,
      });
    });

    await enqueueOutboxEvent(tx, {
      eventType: "merchant.status.changed.v1",
      idempotencyKey: `merch-status-chg:${merchant.publicId}:${input.nextStatus}:${now.getTime()}`,
      payload: {
        eventType: "merchant.status.changed.v1",
        merchantId: merchant.id,
        merchantPublicId: merchant.publicId,
        action: input.nextStatus,
        fromStatus: merchant.operatingStatus,
        toStatus: input.nextStatus,
        changedAt: now.toISOString(),
        reason: cleanReason,
      },
      clock,
    });
  });

  if (input.nextStatus === "suspended") {
    await notifyMerchantOwners(
      deps,
      merchant.id,
      "merchant.status.suspended.v1",
      `merch-suspended:${merchant.publicId}:${now.getTime()}`,
      () => ({
        merchantDisplayName: merchant.displayName,
        reasonSummary: cleanReason,
        suspendedAtFormatted: now.toISOString(),
        supportUrl: `${getAppUrl(deps)}/legal/privacy-requests`,
      })
    );
  }

  await Promise.all([
    publishRealtimeEvent(
      privateMerchantChannel(merchant.id),
      "merchant.updated",
      "merchant",
      {
        merchantPublicId: merchant.publicId,
        action: "operating_status_changed",
        toStatus: input.nextStatus,
      },
      deps.redis
    ),
    publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
      queue: "merchants",
      action: "operating_status_changed",
      merchantPublicId: merchant.publicId,
    }),
  ]);

  return {
    merchantPublicId: merchant.publicId,
    fromStatus: merchant.operatingStatus as MerchantOperatingStatus,
    toStatus: input.nextStatus,
  };
}

/**
 * Worker 1：认证到期前提醒扫描（场景 #16，按认证周期唯一幂等，绝不每天重复轰炸）。
 */
export async function runMerchantVerificationExpiringReminders(
  deps: MerchantVerificationDeps
): Promise<{ remindedCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const env = getEnv();
  const reminderDays = deps.expiringReminderDays ?? env.MERCHANT_EXPIRING_REMINDER_DAYS;
  const horizon = new Date(now.getTime() + reminderDays * 24 * 60 * 60 * 1000);

  const candidates = await deps.db
    .select()
    .from(merchants)
    .where(
      and(
        eq(merchants.operatingStatus, "verified"),
        lte(merchants.expiresAt, horizon),
        or(
          isNull(merchants.expiringReminderForExpiresAt),
          ne(merchants.expiringReminderForExpiresAt, merchants.expiresAt)
        )
      )
    );

  let remindedCount = 0;
  for (const m of candidates) {
    if (!m.expiresAt || m.expiresAt.getTime() <= now.getTime()) continue;
    const claimed = await deps.db
      .update(merchants)
      .set({
        expiringReminderForExpiresAt: m.expiresAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(merchants.id, m.id),
          eq(merchants.operatingStatus, "verified"),
          or(
            isNull(merchants.expiringReminderForExpiresAt),
            ne(merchants.expiringReminderForExpiresAt, m.expiresAt)
          )
        )
      )
      .returning({ id: merchants.id });

    if (claimed.length === 0) continue;
    remindedCount += 1;

    await notifyMerchantOwners(
      deps,
      m.id,
      "merchant.verification.expiring.v1",
      `merch-expiring:${m.publicId}:${m.expiresAt.toISOString()}`,
      () => ({
        merchantDisplayName: m.displayName,
        expiresAtFormatted: m.expiresAt!.toISOString(),
        renewUrl: `${getAppUrl(deps)}/merchants/${encodeURIComponent(m.slug)}/manage`,
      })
    );
  }

  return { remindedCount };
}

/**
 * Worker 2：认证到期自动转为 Expired（场景 #17 + 领域事件）。
 */
export async function runMerchantVerificationExpiryScan(
  deps: MerchantVerificationDeps
): Promise<{ expiredCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const dueRows = await deps.db
    .select()
    .from(merchants)
    .where(
      and(
        eq(merchants.operatingStatus, "verified"),
        lte(merchants.expiresAt, now)
      )
    );

  let expiredCount = 0;
  for (const m of dueRows) {
    const updated = await deps.db.transaction(async (tx) => {
      const flipped = await tx
        .update(merchants)
        .set({
          operatingStatus: "expired",
          badgeScope: "none",
          updatedAt: now,
        })
        .where(and(eq(merchants.id, m.id), eq(merchants.operatingStatus, "verified")))
        .returning({ id: merchants.id });

      if (flipped.length === 0) return false;

      await withPublicIdCollisionRetry(async (histPublicId) => {
        await tx.insert(merchantStatusHistory).values({
          publicId: histPublicId,
          merchantId: m.id,
          fromStatus: "verified",
          toStatus: "expired",
          actorAccountId: null,
          reason: "主体认证有效期届满，系统 Worker 自动置为 Expired",
          createdAt: now,
        });
      });

      await enqueueOutboxEvent(tx, {
        eventType: "merchant.status.changed.v1",
        idempotencyKey: `merch-expired-chg:${m.publicId}:${m.expiresAt?.toISOString() ?? now.getTime()}`,
        payload: {
          eventType: "merchant.status.changed.v1",
          merchantId: m.id,
          merchantPublicId: m.publicId,
          action: "expired",
          fromStatus: "verified",
          toStatus: "expired",
          changedAt: now.toISOString(),
        },
        clock,
      });

      return true;
    });

    if (!updated) continue;
    expiredCount += 1;

    await notifyMerchantOwners(
      deps,
      m.id,
      "merchant.status.expired.v1",
      `merch-expired-mail:${m.publicId}:${m.expiresAt?.toISOString() ?? now.getTime()}`,
      () => ({
        merchantDisplayName: m.displayName,
        expiredAtFormatted: (m.expiresAt ?? now).toISOString(),
        renewUrl: `${getAppUrl(deps)}/merchants/${encodeURIComponent(m.slug)}/manage`,
      })
    );
  }

  return { expiredCount };
}

/**
 * Worker 3：清理逾期超出留存期的私有认证敏件原件（不永久保存敏感证件原件）。
 */
export async function runMerchantEvidenceRetentionPurge(
  deps: MerchantVerificationDeps
): Promise<{ purgedCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const storage = deps.evidenceStorage ?? createPrivateEvidenceStorageAdapter(getEnv());

  const expiredEvidences = await deps.db
    .select()
    .from(merchantEvidences)
    .where(
      and(
        isNull(merchantEvidences.purgedAt),
        lte(merchantEvidences.retentionUntil, now)
      )
    );

  let purgedCount = 0;
  for (const ev of expiredEvidences) {
    await storage.deleteObject(ev.objectKey).catch(() => undefined);
    const updated = await deps.db
      .update(merchantEvidences)
      .set({ purgedAt: now })
      .where(and(eq(merchantEvidences.id, ev.id), isNull(merchantEvidences.purgedAt)))
      .returning({ id: merchantEvidences.id });
    if (updated.length > 0) {
      purgedCount += 1;
    }
  }

  return { purgedCount };
}
