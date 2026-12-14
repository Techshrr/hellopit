import type Redis from "ioredis";
import {
  expireInactiveTradeTopics,
  recalculateActiveTopicHotScores,
} from "@/modules/discussion";
import {
  runTrustLevelEvaluationBatch,
  type TrustLevelPolicyConfig,
} from "@/modules/engagement";
import { cleanupOrphanMediaAssets, getMediaDeps } from "@/modules/media";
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
import { createMailAdapter, type MailAdapter } from "@/shared/adapters";
import type { Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { runWithJobIdempotency } from "@/shared/outbox";

export const MEDIA_CLEANUP_JOB_NAME = "media.cleanup_orphans" as const;
export const TRUST_LEVEL_EVAL_JOB_NAME = "engagement.evaluate_trust_levels" as const;
export const HOT_SCORE_RECALC_JOB_NAME = "discussion.recalculate_hot_scores" as const;
export const TRADE_AUTO_EXPIRE_JOB_NAME = "discussion.expire_trade_topics" as const;
export const NOTIFICATION_REPLY_CREATED_EVENT = "notification.reply_created" as const;
export const NOTIFICATION_UPVOTE_RECEIVED_EVENT = "notification.upvote_received" as const;

export interface WorkerJobOverrides {
  clock?: Clock;
  redis?: Redis;
  mailAdapter?: MailAdapter;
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
