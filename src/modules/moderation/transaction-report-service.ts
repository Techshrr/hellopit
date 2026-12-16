import { and, desc, eq } from "drizzle-orm";
import type Redis from "ioredis";
import { getTopicModerationMeta } from "@/modules/discussion";
import {
  assertActorCanReportTransaction,
  getTransactionModerationTargetContext,
  hideTradeReviewByModeration,
  MarketplaceError,
  type TradeTransactionStatus,
} from "@/modules/marketplace";
import {
  adminSetMerchantOperatingStatus,
  getMerchantByPublicIdOrSlug,
  listMerchantTradeNotificationAccountIds,
  MerchantError,
} from "@/modules/merchant";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  privateAdminChannel,
  privateUserChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { getRedis } from "@/shared/redis";
import { moderateFreezeTradeDispute } from "./enforcement-service";
import { ModerationError } from "./errors";
import { assertCanModerateNode, assertStaffRole, type ModerationActor } from "./permissions";
import { reports } from "./schema";
import {
  appendModerationLog,
  enqueueModerationEmail,
  moderateMuteAccount,
} from "./service";

export const TRANSACTION_REPORT_CATEGORIES = [
  "fraud",
  "false_info",
  "merchant_impersonation",
  "harassment",
  "identity_spoofing",
  "prohibited_item_or_service",
  "other_severe_violation",
] as const;

export type TransactionReportCategory = (typeof TRANSACTION_REPORT_CATEGORIES)[number];

export const TRANSACTION_REPORT_CATEGORY_LABELS: Record<TransactionReportCategory, string> = {
  fraud: "涉嫌欺诈或骗取财物",
  false_info: "虚假交易信息或误导承诺",
  merchant_impersonation: "冒充商家或伪造主体资质",
  harassment: "恶意骚扰、威胁或不当言行",
  identity_spoofing: "身份冒用或异常多号刷单",
  prohibited_item_or_service: "发布违规违禁商品或服务",
  other_severe_violation: "其他严重违反社区规则行为",
};

const VISIBLE_STATUS_LABELS: Record<string, string> = {
  submitted: "已受理待分配",
  under_review: "审核核查中",
  needs_info: "需您补充说明",
  resolved_action_taken: "已核查并依据社区规则处置",
  closed_no_action: "已核查归档",
};

export interface MyReportItem {
  publicId: string;
  targetType: string;
  targetPublicId: string;
  category: string | null;
  categoryLabel: string | null;
  relatedTopicPublicId: string | null;
  relatedMerchantPublicId: string | null;
  reporterVisibleStatus: string;
  reporterVisibleStatusLabel: string;
  publicSummary: string;
  status: string;
  reason: string;
  createdAt: string;
  handledAt: string | null;
}

function rethrowMappedModuleError(error: unknown): never {
  if (error instanceof MarketplaceError) {
    throw new ModerationError(error.code, error.status, error.message);
  }
  if (error instanceof MerchantError) {
    throw new ModerationError(error.code, error.status, error.message);
  }
  throw error;
}

/**
 * 交易全五态异常举报（复用 moderation，不改动交易状态、不重开 Completed）：
 * - 严格验证举报人属于买方/卖方主体或其有效授权 Owner / Trade Manager（Editor 与非参与方一律 403）；
 * - 写入举报并发送 #45 受理确认邮件。
 */
export async function createTransactionReport(
  db: Database,
  input: {
    reporterAccountId: number;
    transactionPublicId: string;
    category: TransactionReportCategory;
    reason: string;
    appUrl?: string;
    now?: Date;
  }
): Promise<{
  publicId: string;
  status: "pending";
  reporterVisibleStatus: "submitted";
  transactionPublicId: string;
  transactionStatus: TradeTransactionStatus;
}> {
  if (!TRANSACTION_REPORT_CATEGORIES.includes(input.category)) {
    throw new ModerationError("INVALID_REPORT_CATEGORY", 400, "不支持的交易异常举报分类");
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5 || cleanReason.length > 500) {
    throw new ModerationError("INVALID_REASON", 400, "举报详细说明需在 5 到 500 字符之间");
  }

  let txCtx;
  try {
    txCtx = await assertActorCanReportTransaction(db, {
      transactionPublicId: input.transactionPublicId,
      actorAccountId: input.reporterAccountId,
    });
  } catch (error) {
    rethrowMappedModuleError(error);
  }

  const topicMeta = await getTopicModerationMeta(db, txCtx.topicPublicId);
  const reporterParty =
    txCtx.reporterSide === "buyer" ? txCtx.buyerParty : txCtx.sellerParty;
  const now = input.now ?? systemClock.now();
  const appUrl = (input.appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");

  const createdPublicId = await db.transaction(async (tx) => {
    const publicId = await withPublicIdCollisionRetry(async (pid) => {
      await tx.insert(reports).values({
        publicId: pid,
        reporterAccountId: input.reporterAccountId,
        reporterPartyType: reporterParty.partyType,
        reporterPartyId: reporterParty.partyId,
        targetType: "trade_transaction",
        targetPublicId: txCtx.transactionPublicId,
        nodeId: topicMeta?.nodeId ?? null,
        category: input.category,
        relatedTopicPublicId: txCtx.topicPublicId,
        relatedMerchantPublicId: txCtx.relatedMerchantPublicId,
        reporterVisibleStatus: "submitted",
        publicSummary: "",
        reason: cleanReason,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });
      return pid;
    });

    await enqueueModerationEmail(tx, db, {
      eventType: "moderation.report.submitted.v1",
      idempotencyKey: `mod-report-submitted:${publicId}`,
      recipientAccountId: input.reporterAccountId,
      now,
      variablesBuilder: () => ({
        reportPublicId: publicId,
        targetSummary: `交易 #${txCtx.transactionPublicId}（${TRANSACTION_REPORT_CATEGORY_LABELS[input.category]}）`,
        myReportsUrl: `${appUrl}/moderation/my-reports`,
      }),
    });

    return publicId;
  });

  await publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
    queue: "reports",
    action: "created",
    reportPublicId: createdPublicId,
    targetType: "trade_transaction",
  });

  return {
    publicId: createdPublicId,
    status: "pending",
    reporterVisibleStatus: "submitted",
    transactionPublicId: txCtx.transactionPublicId,
    transactionStatus: txCtx.status,
  };
}

/**
 * 举报人查看自己的举报受理进度：
 * 严格禁止选出与返回 `resolutionNote`（内部审核笔记）、`handledByAccountId` 及他人隐私。
 */
export async function listMyReports(
  db: Database,
  reporterAccountId: number,
  options: { limit?: number } = {}
): Promise<MyReportItem[]> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const rows = await db
    .select({
      publicId: reports.publicId,
      targetType: reports.targetType,
      targetPublicId: reports.targetPublicId,
      category: reports.category,
      relatedTopicPublicId: reports.relatedTopicPublicId,
      relatedMerchantPublicId: reports.relatedMerchantPublicId,
      reporterVisibleStatus: reports.reporterVisibleStatus,
      publicSummary: reports.publicSummary,
      status: reports.status,
      reason: reports.reason,
      createdAt: reports.createdAt,
      handledAt: reports.handledAt,
    })
    .from(reports)
    .where(eq(reports.reporterAccountId, reporterAccountId))
    .orderBy(desc(reports.createdAt), desc(reports.id))
    .limit(limit);

  return rows.map((row) => {
    const visStatus =
      row.reporterVisibleStatus ??
      (row.status === "resolved"
        ? "resolved_action_taken"
        : row.status === "dismissed"
          ? "closed_no_action"
          : "submitted");
    const catKey = row.category as TransactionReportCategory | null;
    return {
      publicId: row.publicId,
      targetType: row.targetType,
      targetPublicId: row.targetPublicId,
      category: row.category,
      categoryLabel:
        catKey && catKey in TRANSACTION_REPORT_CATEGORY_LABELS
          ? TRANSACTION_REPORT_CATEGORY_LABELS[catKey]
          : null,
      relatedTopicPublicId: row.relatedTopicPublicId,
      relatedMerchantPublicId: row.relatedMerchantPublicId,
      reporterVisibleStatus: visStatus,
      reporterVisibleStatusLabel: VISIBLE_STATUS_LABELS[visStatus] ?? visStatus,
      publicSummary: row.publicSummary,
      status: row.status,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      handledAt: row.handledAt ? row.handledAt.toISOString() : null,
    };
  });
}

/**
 * 工作人员推进举报处理阶段（审核中 / 要求补充说明）：
 * - 内部笔记 `internalNote` 仅写入 `resolutionNote` 与 `moderation_logs`，严禁暴露给举报人或进入邮件；
 * - 对外提示通过 `publicPromptOrSummary` 发送 #46（`needs_info`）或 #47（`under_review`）。
 */
export async function updateReportProgressForModeration(
  db: Database,
  actor: ModerationActor,
  input: {
    reportPublicId: string;
    action: "under_review" | "needs_info";
    publicPromptOrSummary?: string;
    internalNote: string;
    appUrl?: string;
    now?: Date;
  }
): Promise<{
  publicId: string;
  status: string;
  reporterVisibleStatus: string;
}> {
  const internalNote = input.internalNote.trim();
  if (!internalNote) {
    throw new ModerationError("INVALID_REASON", 400, "推进举报状态必须填写内部审核说明");
  }
  const publicPrompt = input.publicPromptOrSummary?.trim() ?? "";
  if (input.action === "needs_info" && publicPrompt.length < 2) {
    throw new ModerationError("MISSING_PUBLIC_PROMPT", 400, "要求补充说明时必须填写面向举报人的补充提示");
  }
  if (publicPrompt.length > 300) {
    throw new ModerationError("INVALID_PUBLIC_SUMMARY", 400, "对外公开提示不得超过 300 字符");
  }

  const existing = await db
    .select()
    .from(reports)
    .where(eq(reports.publicId, input.reportPublicId.trim()))
    .limit(1);
  const report = existing[0];
  if (!report) {
    throw new ModerationError("REPORT_NOT_FOUND", 404, "举报记录不存在");
  }
  if (report.status === "resolved" || report.status === "dismissed") {
    throw new ModerationError("REPORT_ALREADY_FINALIZED", 409, "该举报已进入终态，无法回退为审核中");
  }

  const staffRole =
    report.nodeId !== null
      ? await assertCanModerateNode(db, actor, report.nodeId)
      : assertStaffRole(actor);
  const now = input.now ?? systemClock.now();
  const appUrl = (input.appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");

  await db.transaction(async (tx) => {
    const updated = await tx
      .update(reports)
      .set({
        status: input.action,
        reporterVisibleStatus: input.action,
        publicSummary: publicPrompt || report.publicSummary,
        handledByAccountId: actor.accountId,
        resolutionNote: internalNote,
        updatedAt: now,
      })
      .where(
        and(
          eq(reports.id, report.id),
          eq(reports.status, report.status)
        )
      )
      .returning({ id: reports.id });

    if (updated.length === 0) {
      throw new ModerationError("REPORT_CONFLICT", 409, "举报状态发生并发变更，请刷新后重试");
    }

    await appendModerationLog(tx, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: `report_${input.action}`,
      targetType: "report",
      targetPublicId: report.publicId,
      nodeId: report.nodeId,
      beforeState: report.status,
      afterState: input.action,
      reason: internalNote,
      now,
    });

    if (input.action === "needs_info") {
      await enqueueModerationEmail(tx, db, {
        eventType: "moderation.report.needs_info.v1",
        idempotencyKey: `mod-report-needs-info:${report.publicId}:${now.getTime()}`,
        recipientAccountId: report.reporterAccountId,
        now,
        variablesBuilder: () => ({
          reportPublicId: report.publicId,
          requestPrompt: publicPrompt,
          myReportsUrl: `${appUrl}/moderation/my-reports`,
        }),
      });
    } else {
      await enqueueModerationEmail(tx, db, {
        eventType: "moderation.report.status_updated.v1",
        idempotencyKey: `mod-report-status:${report.publicId}:${now.getTime()}`,
        recipientAccountId: report.reporterAccountId,
        now,
        variablesBuilder: () => ({
          reportPublicId: report.publicId,
          visibleStatus: VISIBLE_STATUS_LABELS.under_review ?? "审核核查中",
          myReportsUrl: `${appUrl}/moderation/my-reports`,
        }),
      });
    }
  });

  await Promise.all([
    publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
      queue: "reports",
      action: input.action,
      reportPublicId: report.publicId,
    }),
    publishRealtimeEvent(
      privateUserChannel(report.reporterAccountId),
      "trade.report_updated",
      "user",
      {
        reportPublicId: report.publicId,
        status: input.action,
        reporterVisibleStatus: input.action,
      }
    ),
  ]);

  return {
    publicId: report.publicId,
    status: input.action,
    reporterVisibleStatus: input.action,
  };
}

/**
 * 交易异常举报引发的联动社区治理处置（仅社区/商家/帖子治理，绝不改变 `trade_transactions.status`，绝不重开 `Completed`）：
 * - `freeze_topic_dispute`: 冻结关联公开 Trade Topic 为 `Disputed` 风险警示并向原帖作者发送 #49 治理通知；
 * - `suspend_merchant`: 将涉事商家置为 `suspended`（若通过 Moderation 调用则写双审计并发送 #49 治理通知）；
 * - `mute_party_account`: 对涉事账号执行社区禁言（内部已记录 log 并投递 #49 通知）。
 */
export async function moderateApplyTransactionGovernance(
  db: Database,
  actor: ModerationActor,
  input: {
    transactionPublicId: string;
    action: "freeze_topic_dispute" | "suspend_merchant" | "mute_party_account";
    reason: string;
    targetAccountPublicId?: string;
    merchantPublicId?: string;
    durationHours?: number;
    redis?: Redis;
    appUrl?: string;
    now?: Date;
  }
): Promise<{
  ok: true;
  action: string;
  transactionPublicId: string;
  transactionStatusPreserved: TradeTransactionStatus;
}> {
  const staffRole = assertStaffRole(actor);
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 3) {
    throw new ModerationError("INVALID_REASON", 400, "治理联动处置必须填写 3 字以上理由");
  }

  const txCtx = await getTransactionModerationTargetContext(db, input.transactionPublicId);
  if (!txCtx) {
    throw new ModerationError("TRANSACTION_NOT_FOUND", 404, "对应交易记录不存在");
  }

  const now = input.now ?? systemClock.now();
  const appUrl = (input.appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");

  if (input.action === "freeze_topic_dispute") {
    const topicMeta = await getTopicModerationMeta(db, txCtx.topicPublicId);
    await moderateFreezeTradeDispute(db, actor, {
      topicPublicId: txCtx.topicPublicId,
      reason: cleanReason,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "trade_transaction_governance_freeze_topic",
      targetType: "trade_transaction",
      targetPublicId: txCtx.transactionPublicId,
      beforeState: txCtx.status,
      afterState: txCtx.status,
      reason: cleanReason,
      now,
    });

    if (topicMeta) {
      await enqueueModerationEmail(db, db, {
        eventType: "moderation.governance.notified.v1",
        idempotencyKey: `mod-gov-topic-dispute:${txCtx.topicPublicId}:${now.getTime()}`,
        recipientAccountId: topicMeta.authorAccountId,
        now,
        variablesBuilder: () => ({
          targetTypeLabel: `交易主题 #${txCtx.topicPublicId}`,
          actionSummary: "公开主题已置为 Disputed 争议风险警示并锁定回复（交易记录主状态保持不变）",
          reasonSummary: cleanReason,
          appealOrSupportUrl: `${appUrl}/t/${encodeURIComponent(txCtx.topicPublicId)}`,
        }),
      });
    }
  } else if (input.action === "suspend_merchant") {
    const targetMerchantPublicId = input.merchantPublicId?.trim() || txCtx.relatedMerchantPublicId;
    if (!targetMerchantPublicId) {
      throw new ModerationError("MERCHANT_NOT_IN_TRANSACTION", 400, "该笔交易未关联可暂停的商家主体");
    }

    try {
      const merchant = await getMerchantByPublicIdOrSlug(db, targetMerchantPublicId);
      const env = getEnv();
      const res = await adminSetMerchantOperatingStatus(
        {
          db,
          redis: input.redis ?? getRedis(),
          clock: { now: () => now, nowMs: () => now.getTime() },
          appUrl,
          evidenceRetentionDays: env.MERCHANT_EVIDENCE_RETENTION_DAYS,
        },
        {
          merchantPublicIdOrSlug: merchant.publicId,
          adminAccountId: actor.accountId,
          nextStatus: "suspended",
          reason: cleanReason,
        }
      );

      await appendModerationLog(db, {
        actorAccountId: actor.accountId,
        actorRole: staffRole,
        action: "merchant_suspend_from_transaction_report",
        targetType: "merchant",
        targetPublicId: merchant.publicId,
        beforeState: res.fromStatus,
        afterState: res.toStatus,
        reason: cleanReason,
        now,
      });

      const notifyAccountIds = await listMerchantTradeNotificationAccountIds(db, merchant.id);
      for (const recipientId of notifyAccountIds) {
        await enqueueModerationEmail(db, db, {
          eventType: "moderation.governance.notified.v1",
          idempotencyKey: `mod-gov-merch-suspend:${merchant.publicId}:acct_${recipientId}:${now.getTime()}`,
          recipientAccountId: recipientId,
          now,
          variablesBuilder: () => ({
            targetTypeLabel: `认证商家 ${merchant.displayName} (#${merchant.publicId})`,
            actionSummary: "商家经营状态已置为 Suspended（暂停新业务及交易侧操作，历史记录与已成交记录均保留不篡改）",
            reasonSummary: cleanReason,
            appealOrSupportUrl: `${appUrl}/legal/privacy-requests`,
          }),
        });
      }
    } catch (error) {
      rethrowMappedModuleError(error);
    }
  } else {
    const targetPublicId = input.targetAccountPublicId?.trim();
    if (!targetPublicId) {
      throw new ModerationError("TARGET_ACCOUNT_REQUIRED", 400, "请指定要禁言的目标账号 Public ID");
    }
    const durationHours = input.durationHours ?? 24;
    await moderateMuteAccount(db, actor, {
      targetAccountPublicId: targetPublicId,
      durationHours,
      reason: cleanReason,
      appUrl,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "trade_transaction_governance_mute_party",
      targetType: "trade_transaction",
      targetPublicId: txCtx.transactionPublicId,
      beforeState: txCtx.status,
      afterState: txCtx.status,
      reason: `${targetPublicId}: ${cleanReason}`,
      now,
    });
  }

  await publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
    queue: "reports",
    action: input.action,
    transactionPublicId: txCtx.transactionPublicId,
  });

  return {
    ok: true,
    action: input.action,
    transactionPublicId: txCtx.transactionPublicId,
    transactionStatusPreserved: txCtx.status,
  };
}

/**
 * 治理隐藏违规交易评价并立即触发商家 Merchant Reputation 重算（不改交易状态，记录不可篡改日志）。
 */
export async function moderateHideTradeReview(
  db: Database,
  actor: ModerationActor,
  input: {
    reviewPublicId: string;
    reason: string;
    now?: Date;
  }
): Promise<{
  ok: true;
  reviewPublicId: string;
  previousVisibility: string;
  merchantId: number | null;
}> {
  const staffRole = assertStaffRole(actor);
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 2) {
    throw new ModerationError("INVALID_REASON", 400, "隐藏违规评价必须填写理由");
  }

  const now = input.now ?? systemClock.now();
  try {
    const res = await hideTradeReviewByModeration(db, {
      reviewPublicId: input.reviewPublicId,
      reason: cleanReason,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "trade_review_hide",
      targetType: "trade_review",
      targetPublicId: res.reviewPublicId,
      beforeState: res.previousVisibility,
      afterState: "moderation_hidden",
      reason: cleanReason,
      now,
    });

    return {
      ok: true,
      ...res,
    };
  } catch (error) {
    rethrowMappedModuleError(error);
  }
}
