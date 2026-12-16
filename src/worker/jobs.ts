import type Redis from "ioredis";
import {
  closeActiveMerchantTradeTopics,
  expireInactiveTradeTopics,
  expireStalePinnedTopics,
  listOwnDiscussionForPrivacyExport,
  recalculateActiveTopicHotScores,
  TRADE_TOPIC_DISPUTED_EVENT,
  TRADE_TOPIC_LEFT_ACTIVE_EVENT,
} from "@/modules/discussion";
import {
  getAccountCreditSummary,
  listBookmarkedTopics,
  listIgnoredTopics,
  runTrustLevelEvaluationBatch,
  type TrustLevelPolicyConfig,
} from "@/modules/engagement";
import { getOwnPrivacyExportAccountSnapshot } from "@/modules/identity";
import {
  PRIVACY_EXPORT_JOB_NAME,
  completePrivacyExportJob,
  listMyPrivacyRequests,
  listPublicLegalDocuments,
} from "@/modules/legal";
import {
  closePendingIntentsByTopic,
  expireInactiveTradeTransactions,
  expirePendingTradeIntents,
  notifyCounterpartiesOfSuspendedMerchant,
  notifyOpenTransactionsOfDisputedTopic,
  publishExpiredDoubleBlindReviews,
  timeoutCompletionClaims,
  TRADE_COMPLETION_TIMEOUT_JOB_NAME,
  TRADE_INACTIVITY_EXPIRE_JOB_NAME,
  TRADE_INTENT_EXPIRY_SCAN_JOB_NAME,
  TRADE_REVIEW_PUBLISH_JOB_NAME,
} from "@/modules/marketplace";
import { cleanupOrphanMediaAssets, getMediaDeps } from "@/modules/media";
import {
  MERCHANT_EVIDENCE_PURGE_JOB_NAME,
  MERCHANT_EXPIRE_SCAN_JOB_NAME,
  MERCHANT_EXPIRING_SCAN_JOB_NAME,
  runMerchantEvidenceRetentionPurge,
  runMerchantVerificationExpiringReminders,
  runMerchantVerificationExpiryScan,
} from "@/modules/merchant";
import { listOwnReportsForPrivacyExport } from "@/modules/moderation";
import {
  deliverOutboxEmailJob,
  getNotificationDeps,
  handleReplyCreatedNotification,
  handleUpvoteNotification,
  isKnownOutboxEmailEventType,
  type OutboxEmailJobPayload,
  type ReplyCreatedNotificationPayload,
  type UpvoteNotificationPayload,
} from "@/modules/notification";
import {
  checkForUpdates,
  UPDATE_CHECK_JOB_NAME,
} from "@/modules/updater";
import { createMailAdapter, type MailAdapter } from "@/shared/adapters";
import type { ObjectStorageAdapter } from "@/shared/adapters/object-storage";
import type { Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { runWithJobIdempotency } from "@/shared/outbox";

export const MEDIA_CLEANUP_JOB_NAME = "media.cleanup_orphans" as const;
export const TRUST_LEVEL_EVAL_JOB_NAME = "engagement.evaluate_trust_levels" as const;
export const HOT_SCORE_RECALC_JOB_NAME = "discussion.recalculate_hot_scores" as const;
export const TRADE_AUTO_EXPIRE_JOB_NAME = "discussion.expire_trade_topics" as const;
export const PIN_EXPIRY_SCAN_JOB_NAME = "discussion.expire_pinned_topics" as const;
export { UPDATE_CHECK_JOB_NAME };
export const NOTIFICATION_REPLY_CREATED_EVENT = "notification.reply_created" as const;
export const NOTIFICATION_UPVOTE_RECEIVED_EVENT = "notification.upvote_received" as const;

export interface WorkerJobOverrides {
  clock?: Clock;
  redis?: Redis;
  mailAdapter?: MailAdapter;
  evidenceStorage?: ObjectStorageAdapter;
  appUrl?: string;
  trustLevelPolicy?: TrustLevelPolicyConfig | null;
}

export async function executeWorkerJobPayload(
  db: Database,
  jobName: string,
  payload: Record<string, unknown> | undefined,
  overrides: WorkerJobOverrides = {}
): Promise<unknown> {
  const effectiveName =
    typeof payload?.eventType === "string" && payload.eventType.length > 0
      ? payload.eventType
      : jobName;

  if (effectiveName === MEDIA_CLEANUP_JOB_NAME) {
    return cleanupOrphanMediaAssets(getMediaDeps());
  }

  if (effectiveName === TRUST_LEVEL_EVAL_JOB_NAME) {
    return runTrustLevelEvaluationBatch({
      db,
      clock: overrides.clock,
      policy: overrides.trustLevelPolicy,
    });
  }

  if (effectiveName === HOT_SCORE_RECALC_JOB_NAME) {
    return recalculateActiveTopicHotScores(db, {
      now: overrides.clock?.now(),
    });
  }

  if (effectiveName === TRADE_AUTO_EXPIRE_JOB_NAME) {
    return expireInactiveTradeTopics(db, {
      now: overrides.clock?.now(),
    });
  }

  if (effectiveName === PIN_EXPIRY_SCAN_JOB_NAME) {
    return expireStalePinnedTopics(db, {
      now: overrides.clock?.now(),
    });
  }

  if (effectiveName === TRADE_INTENT_EXPIRY_SCAN_JOB_NAME) {
    return expirePendingTradeIntents({
      db,
      clock: overrides.clock,
      appUrl: overrides.appUrl,
    });
  }

  if (effectiveName === TRADE_COMPLETION_TIMEOUT_JOB_NAME) {
    return timeoutCompletionClaims({
      db,
      clock: overrides.clock,
      appUrl: overrides.appUrl,
    });
  }

  if (effectiveName === TRADE_INACTIVITY_EXPIRE_JOB_NAME) {
    return expireInactiveTradeTransactions({
      db,
      clock: overrides.clock,
      appUrl: overrides.appUrl,
    });
  }

  if (effectiveName === TRADE_REVIEW_PUBLISH_JOB_NAME) {
    return publishExpiredDoubleBlindReviews({
      db,
      clock: overrides.clock,
      appUrl: overrides.appUrl,
    });
  }

  if (effectiveName === UPDATE_CHECK_JOB_NAME) {
    return checkForUpdates(
      {
        db,
        redis: overrides.redis,
        clock: overrides.clock,
      },
      { trigger: "scheduled" }
    );
  }

  if (
    effectiveName === TRADE_TOPIC_DISPUTED_EVENT &&
    payload &&
    typeof payload.topicId === "number" &&
    typeof payload.topicPublicId === "string"
  ) {
    return notifyOpenTransactionsOfDisputedTopic(
      {
        db,
        clock: overrides.clock,
        appUrl: overrides.appUrl,
      },
      {
        topicId: payload.topicId,
        topicPublicId: payload.topicPublicId,
        topicTitle: typeof payload.topicTitle === "string" ? payload.topicTitle : undefined,
      }
    );
  }

  if (
    effectiveName === TRADE_TOPIC_LEFT_ACTIVE_EVENT &&
    payload &&
    typeof payload.topicId === "number" &&
    typeof payload.topicPublicId === "string"
  ) {
    return closePendingIntentsByTopic(
      {
        db,
        clock: overrides.clock,
        appUrl: overrides.appUrl,
      },
      {
        topicId: payload.topicId,
        topicPublicId: payload.topicPublicId,
        topicTitle: typeof payload.topicTitle === "string" ? payload.topicTitle : undefined,
        toStatus: typeof payload.toStatus === "string" ? payload.toStatus : undefined,
        reason:
          typeof payload.reason === "string" ? payload.reason : "Topic left Active status",
      }
    );
  }

  if (effectiveName === MERCHANT_EXPIRING_SCAN_JOB_NAME) {
    return runMerchantVerificationExpiringReminders({
      db,
      redis: overrides.redis ?? getNotificationDeps().redis,
      clock: overrides.clock,
      appUrl: overrides.appUrl,
    });
  }

  if (effectiveName === MERCHANT_EXPIRE_SCAN_JOB_NAME) {
    return runMerchantVerificationExpiryScan({
      db,
      redis: overrides.redis ?? getNotificationDeps().redis,
      clock: overrides.clock,
      appUrl: overrides.appUrl,
    });
  }

  if (effectiveName === MERCHANT_EVIDENCE_PURGE_JOB_NAME) {
    return runMerchantEvidenceRetentionPurge({
      db,
      clock: overrides.clock,
      evidenceStorage: overrides.evidenceStorage,
    });
  }

  if (
    effectiveName === "merchant.status.changed.v1" &&
    payload &&
    typeof payload.merchantId === "number" &&
    (payload.action === "expired" ||
      payload.action === "withdrawn" ||
      payload.action === "suspended")
  ) {
    const closeRes = await closeActiveMerchantTradeTopics(db, {
      merchantId: payload.merchantId,
      reason: `商家经营状态变更（${String(payload.action)}），系统自动关闭名下活跃 Trade Topic`,
      now: overrides.clock?.now(),
    });
    if (payload.action === "suspended") {
      const warnRes = await notifyCounterpartiesOfSuspendedMerchant(
        {
          db,
          clock: overrides.clock,
          appUrl: overrides.appUrl,
        },
        { merchantId: payload.merchantId }
      );
      return { ...closeRes, ...warnRes };
    }
    return closeRes;
  }

  if (
    effectiveName === PRIVACY_EXPORT_JOB_NAME &&
    payload &&
    typeof payload.requestPublicId === "string" &&
    typeof payload.accountId === "number"
  ) {
    const accountId = payload.accountId;
    const requestPublicId = payload.requestPublicId;
    const [account, legalDocs, legalReqs, discussion, bookmarks, ignores, credits, ownReports] =
      await Promise.all([
        getOwnPrivacyExportAccountSnapshot(db, accountId),
        listPublicLegalDocuments(db, { accountId }),
        listMyPrivacyRequests(db, accountId),
        listOwnDiscussionForPrivacyExport(db, accountId),
        listBookmarkedTopics(db, accountId, 200),
        listIgnoredTopics(db, accountId, 200),
        getAccountCreditSummary(db, accountId, 100),
        listOwnReportsForPrivacyExport(db, accountId),
      ]);

    return completePrivacyExportJob(
      {
        db,
        redis: overrides.redis ?? getNotificationDeps().redis,
        mailAdapter: overrides.mailAdapter,
        clock: overrides.clock,
        appUrl: overrides.appUrl,
      },
      {
        requestPublicId,
        accountId,
        rawBundle: {
          generatedAt: (overrides.clock?.now() ?? new Date()).toISOString(),
          notice:
            "本导出包仅包含您本人的可携带个人数据，已自动剔除第三方联系方式、内部审核笔记与敏感凭证。",
          account,
          legal: {
            documentsWithAcceptanceStatus: legalDocs.map((d) => ({
              slug: d.slug,
              activeVersion: d.activeVersion?.version ?? null,
              acceptedByViewer: d.acceptedByViewer ?? false,
            })),
            privacyRequests: legalReqs,
          },
          discussion,
          engagement: {
            bookmarks,
            ignores,
            credits,
          },
          ownSubmittedReports: ownReports,
        },
      }
    );
  }

  if (effectiveName === NOTIFICATION_REPLY_CREATED_EVENT && payload) {
    return handleReplyCreatedNotification(
      {
        db,
        redis: overrides.redis ?? getNotificationDeps().redis,
        clock: overrides.clock,
        mailAdapter: overrides.mailAdapter,
        appUrl: overrides.appUrl,
      },
      payload as unknown as ReplyCreatedNotificationPayload
    );
  }

  if (effectiveName === NOTIFICATION_UPVOTE_RECEIVED_EVENT && payload) {
    return handleUpvoteNotification(
      {
        db,
        redis: overrides.redis ?? getNotificationDeps().redis,
        clock: overrides.clock,
        mailAdapter: overrides.mailAdapter,
        appUrl: overrides.appUrl,
      },
      payload as unknown as UpvoteNotificationPayload
    );
  }

  if (isKnownOutboxEmailEventType(effectiveName) && payload && typeof payload.to === "string") {
    const env = getEnv();
    return deliverOutboxEmailJob(
      {
        db,
        redis: overrides.redis ?? getNotificationDeps().redis,
        mailAdapter: overrides.mailAdapter ?? createMailAdapter(env),
        clock: overrides.clock,
        appUrl: overrides.appUrl ?? env.APP_URL,
      },
      {
        ...(payload as unknown as OutboxEmailJobPayload),
        eventType: effectiveName,
      }
    );
  }

  return { ok: true, ignored: true };
}

/**
 * 幂等执行 Worker 后台任务：基于 processed_jobs 去重，失败时自动释放锁允许 BullMQ 退避重试。
 */
export async function processIdempotentWorkerJob(
  db: Database,
  queueName: string,
  jobId: string | undefined,
  jobName: string,
  payload: Record<string, unknown> | undefined,
  overrides: WorkerJobOverrides = {}
): Promise<{ executed: boolean; result: unknown }> {
  const jobKey = `${queueName}:${jobId ?? jobName}`;
  let executed = false;
  let result: unknown = null;

  await runWithJobIdempotency(db, jobKey, queueName, async () => {
    executed = true;
    result = await executeWorkerJobPayload(db, jobName, payload, overrides);
  });

  return { executed, result };
}
