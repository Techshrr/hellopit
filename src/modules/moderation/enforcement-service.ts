import type Redis from "ioredis";
import {
  DiscussionError,
  getReplyModerationMeta,
  getTopicModerationMeta,
  hideReplyForModeration,
  hideTopicForModeration,
  purgeReplyInDatabase,
  purgeTopicInDatabase,
  transitionTradeStatusByGovernance,
  type TradeStatus,
} from "@/modules/discussion";
import { getMediaDeps, purgeMediaAssetsByTarget, type MediaDeps } from "@/modules/media";
import { redactNotificationsForTarget } from "@/modules/notification";
import { listNodesByIds } from "@/modules/taxonomy";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { redactOutboxPayloadsForTarget } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  publicGlobalChannel,
  publicNodeChannel,
  publicPinsChannel,
  publicTabChannel,
  publicTopicChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { ModerationError } from "./errors";
import { assertCanModerateNode, type ModerationActor } from "./permissions";
import { purgeTombstones } from "./schema";
import { appendModerationLog } from "./service";

function rethrowDiscussionAsModeration(error: unknown): never {
  if (error instanceof DiscussionError) {
    throw new ModerationError(error.code, error.status, error.message);
  }
  throw error;
}

export async function moderateHideTopic(
  db: Database,
  actor: ModerationActor,
  input: { topicPublicId: string; reason: string; now?: Date }
): Promise<{ topicPublicId: string; status: "hidden" }> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ModerationError("INVALID_REASON", 400, "隐藏 Topic 必须填写理由");
  }

  const meta = await getTopicModerationMeta(db, input.topicPublicId);
  if (!meta || meta.status === "purged") {
    throw new ModerationError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
  }

  const staffRole = await assertCanModerateNode(db, actor, meta.nodeId);
  const now = input.now ?? systemClock.now();

  try {
    const hidden = await hideTopicForModeration(db, {
      topicPublicId: input.topicPublicId,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "topic_hide",
      targetType: "topic",
      targetPublicId: input.topicPublicId,
      nodeId: hidden.nodeId,
      beforeState: hidden.previousStatus,
      afterState: "hidden",
      reason,
      now,
    });

    const nodes = await listNodesByIds(db, [hidden.nodeId]).catch(() => []);
    const node = nodes[0];
    const channels = [
      publicTopicChannel(input.topicPublicId),
      publicGlobalChannel(),
      ...(node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : []),
    ];
    await publishRealtimeEvent(channels, "topic.moderated", "community", {
      action: "hidden",
      topicPublicId: input.topicPublicId,
      status: "hidden",
    });
    if (meta.isPinned) {
      await publishRealtimeEvent([publicPinsChannel(), ...channels], "topic.pin_changed", "community", {
        action: "hidden",
        topicPublicId: input.topicPublicId,
      });
    }

    return { topicPublicId: input.topicPublicId, status: "hidden" };
  } catch (error) {
    rethrowDiscussionAsModeration(error);
  }
}

export async function moderateHideReply(
  db: Database,
  actor: ModerationActor,
  input: { replyPublicId: string; reason: string; now?: Date }
): Promise<{ replyPublicId: string; floor: number; status: "hidden" }> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ModerationError("INVALID_REASON", 400, "隐藏回复必须填写理由");
  }

  const meta = await getReplyModerationMeta(db, input.replyPublicId);
  if (!meta || meta.status === "purged") {
    throw new ModerationError("REPLY_NOT_FOUND", 404, "回复不存在");
  }

  const staffRole = await assertCanModerateNode(db, actor, meta.nodeId);
  const now = input.now ?? systemClock.now();

  try {
    const hidden = await hideReplyForModeration(db, {
      replyPublicId: input.replyPublicId,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "reply_hide",
      targetType: "reply",
      targetPublicId: input.replyPublicId,
      nodeId: meta.nodeId,
      beforeState: hidden.previousStatus,
      afterState: "hidden",
      reason,
      now,
    });

    await publishRealtimeEvent(
      publicTopicChannel(meta.topicPublicId),
      "topic.moderated",
      "community",
      {
        action: "reply_hidden",
        topicPublicId: meta.topicPublicId,
        replyPublicId: input.replyPublicId,
        floor: hidden.floor,
      }
    );

    return {
      replyPublicId: input.replyPublicId,
      floor: hidden.floor,
      status: "hidden",
    };
  } catch (error) {
    rethrowDiscussionAsModeration(error);
  }
}

export interface LegalPurgeDeps {
  db: Database;
  redis?: Redis;
  objectStorageAdapter?: MediaDeps["objectStorageAdapter"];
}

export interface LegalPurgeResult {
  tombstonePublicId: string;
  targetType: "topic" | "reply";
  targetPublicId: string;
  deletedMediaCount: number;
  redactedNotificationCount: number;
  redactedOutboxCount: number;
}

/**
 * 全链路法定及隐私不可逆物理清除：
 * 1. PostgreSQL 原文覆写 + Append/联系方式清空（维持楼层占位）；
 * 2. Search 全文索引立即抹除；
 * 3. Object Storage 关联媒体真实删除；
 * 4. Notification 与 Outbox 敏感载荷脱敏 + Redis 关联缓存清理；
 * 5. 写入不含任何敏感原文的清除墓碑与 Moderation Log。
 */
export async function legalPurgeContent(
  deps: LegalPurgeDeps,
  actor: ModerationActor,
  input: {
    targetType: "topic" | "reply";
    targetPublicId: string;
    reasonCode: string;
    now?: Date;
  }
): Promise<LegalPurgeResult> {
  const reasonCode = input.reasonCode.trim().slice(0, 64);
  if (!reasonCode) {
    throw new ModerationError("INVALID_REASON", 400, "法定物理清除必须提供 reasonCode");
  }

  const now = input.now ?? systemClock.now();
  const storageAdapter =
    deps.objectStorageAdapter ?? getMediaDeps().objectStorageAdapter;

  if (input.targetType === "topic") {
    const meta = await getTopicModerationMeta(deps.db, input.targetPublicId);
    if (!meta) {
      throw new ModerationError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }
    const staffRole = await assertCanModerateNode(deps.db, actor, meta.nodeId);

    const purged = await purgeTopicInDatabase(deps.db, {
      topicPublicId: input.targetPublicId,
      now,
    });

    let deletedMediaCount = 0;
    const topicMedia = await purgeMediaAssetsByTarget(
      { db: deps.db, objectStorageAdapter: storageAdapter },
      { targetType: "topic", targetId: purged.topicId }
    );
    deletedMediaCount += topicMedia.deletedCount;

    for (const rid of purged.replyIds) {
      const rMedia = await purgeMediaAssetsByTarget(
        { db: deps.db, objectStorageAdapter: storageAdapter },
        { targetType: "reply", targetId: rid }
      );
      deletedMediaCount += rMedia.deletedCount;
    }

    const redactedNotificationCount = await redactNotificationsForTarget(deps.db, {
      targetType: "topic",
      targetPublicId: input.targetPublicId,
      now,
    });
    let redactedOutboxCount = await redactOutboxPayloadsForTarget(
      deps.db,
      input.targetPublicId
    );
    for (const rPubId of purged.replyPublicIds) {
      redactedOutboxCount += await redactOutboxPayloadsForTarget(deps.db, rPubId);
    }

    if (deps.redis) {
      await deps.redis
        .del(
          `hp:cache:topic:${input.targetPublicId}`,
          `hp:topic:${input.targetPublicId}`
        )
        .catch(() => undefined);
    }

    const tombstonePublicId = await withPublicIdCollisionRetry(async (publicId) => {
      await deps.db.insert(purgeTombstones).values({
        publicId,
        targetType: "topic",
        targetPublicId: input.targetPublicId,
        targetInternalId: purged.topicId,
        reasonCode,
        purgedByAccountId: actor.accountId,
        backupReplayPolicy: "rolling_backup_expiry_and_replay_purge",
        purgedAt: now,
      });
      return publicId;
    });

    await appendModerationLog(deps.db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "legal_purge_topic",
      targetType: "topic",
      targetPublicId: input.targetPublicId,
      nodeId: purged.nodeId,
      beforeState: purged.previousStatus,
      afterState: "purged",
      reason: reasonCode,
      now,
    });

    const nodes = await listNodesByIds(deps.db, [purged.nodeId]).catch(() => []);
    const node = nodes[0];
    const channels = [
      publicTopicChannel(input.targetPublicId),
      publicGlobalChannel(),
      ...(node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : []),
    ];
    await publishRealtimeEvent(
      channels,
      "topic.moderated",
      "community",
      {
        action: "purged",
        topicPublicId: input.targetPublicId,
        status: "purged",
      },
      deps.redis
    );
    if (meta.isPinned) {
      await publishRealtimeEvent(
        [publicPinsChannel(), ...channels],
        "topic.pin_changed",
        "community",
        { action: "purged", topicPublicId: input.targetPublicId },
        deps.redis
      );
    }

    return {
      tombstonePublicId,
      targetType: "topic",
      targetPublicId: input.targetPublicId,
      deletedMediaCount,
      redactedNotificationCount,
      redactedOutboxCount,
    };
  }

  const meta = await getReplyModerationMeta(deps.db, input.targetPublicId);
  if (!meta) {
    throw new ModerationError("REPLY_NOT_FOUND", 404, "回复不存在");
  }
  const staffRole = await assertCanModerateNode(deps.db, actor, meta.nodeId);

  const purged = await purgeReplyInDatabase(deps.db, {
    replyPublicId: input.targetPublicId,
    now,
  });

  const mediaRes = await purgeMediaAssetsByTarget(
    { db: deps.db, objectStorageAdapter: storageAdapter },
    { targetType: "reply", targetId: purged.replyId }
  );

  const redactedNotificationCount = await redactNotificationsForTarget(deps.db, {
    targetType: "reply",
    targetPublicId: input.targetPublicId,
    now,
  });
  const redactedOutboxCount = await redactOutboxPayloadsForTarget(
    deps.db,
    input.targetPublicId
  );

  if (deps.redis) {
    await deps.redis
      .del(`hp:cache:reply:${input.targetPublicId}`)
      .catch(() => undefined);
  }

  const tombstonePublicId = await withPublicIdCollisionRetry(async (publicId) => {
    await deps.db.insert(purgeTombstones).values({
      publicId,
      targetType: "reply",
      targetPublicId: input.targetPublicId,
      targetInternalId: purged.replyId,
      reasonCode,
      purgedByAccountId: actor.accountId,
      backupReplayPolicy: "rolling_backup_expiry_and_replay_purge",
      purgedAt: now,
    });
    return publicId;
  });

  await appendModerationLog(deps.db, {
    actorAccountId: actor.accountId,
    actorRole: staffRole,
    action: "legal_purge_reply",
    targetType: "reply",
    targetPublicId: input.targetPublicId,
    nodeId: purged.nodeId,
    beforeState: purged.previousStatus,
    afterState: `purged_floor_${purged.floor}`,
    reason: reasonCode,
    now,
  });

  await publishRealtimeEvent(
    publicTopicChannel(meta.topicPublicId),
    "topic.moderated",
    "community",
    {
      action: "reply_purged",
      topicPublicId: meta.topicPublicId,
      replyPublicId: input.targetPublicId,
      floor: purged.floor,
    },
    deps.redis
  );

  return {
    tombstonePublicId,
    targetType: "reply",
    targetPublicId: input.targetPublicId,
    deletedMediaCount: mediaRes.deletedCount,
    redactedNotificationCount,
    redactedOutboxCount,
  };
}

/**
 * 触发 Trade Topic 争议冻结（Disputed）：
 * 仅 Moderator / Admin 可触发（普通用户或作者返回 403），自动锁定回复并保持公开警示页非 404。
 */
export async function moderateFreezeTradeDispute(
  db: Database,
  actor: ModerationActor,
  input: { topicPublicId: string; reason: string; now?: Date }
) {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ModerationError("INVALID_REASON", 400, "触发交易争议冻结必须填写理由");
  }

  const meta = await getTopicModerationMeta(db, input.topicPublicId);
  if (!meta || meta.status !== "active") {
    throw new ModerationError("TOPIC_NOT_FOUND", 404, "目标交易主题不存在或当前不可操作");
  }

  const staffRole = await assertCanModerateNode(db, actor, meta.nodeId);
  const now = input.now ?? systemClock.now();

  try {
    const res = await transitionTradeStatusByGovernance(db, {
      topicPublicId: input.topicPublicId,
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      targetStatus: "Disputed",
      reason,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "trade_dispute_freeze",
      targetType: "topic",
      targetPublicId: input.topicPublicId,
      nodeId: meta.nodeId,
      beforeState: res.fromStatus,
      afterState: res.toStatus,
      reason,
      now,
    });

    const nodes = await listNodesByIds(db, [meta.nodeId]).catch(() => []);
    const node = nodes[0];
    await publishRealtimeEvent(
      [
        publicTopicChannel(input.topicPublicId),
        publicGlobalChannel(),
        ...(node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : []),
      ],
      "topic.moderated",
      "community",
      {
        action: "trade_dispute_freeze",
        topicPublicId: input.topicPublicId,
        tradeStatus: res.toStatus,
      }
    );

    return res;
  } catch (error) {
    rethrowDiscussionAsModeration(error);
  }
}

/**
 * 解除 Trade Topic 争议冻结并恢复目标状态：仅 Moderator / Admin 可调用。
 */
export async function moderateResolveTradeDispute(
  db: Database,
  actor: ModerationActor,
  input: {
    topicPublicId: string;
    restoreStatus: Exclude<TradeStatus, "Disputed">;
    reason: string;
    now?: Date;
  }
) {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ModerationError("INVALID_REASON", 400, "解除交易争议必须填写审核结论");
  }

  const meta = await getTopicModerationMeta(db, input.topicPublicId);
  if (!meta || meta.status !== "active") {
    throw new ModerationError("TOPIC_NOT_FOUND", 404, "目标交易主题不存在或当前不可操作");
  }

  const staffRole = await assertCanModerateNode(db, actor, meta.nodeId);
  const now = input.now ?? systemClock.now();

  try {
    const res = await transitionTradeStatusByGovernance(db, {
      topicPublicId: input.topicPublicId,
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      targetStatus: input.restoreStatus,
      reason,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: "trade_dispute_resolve",
      targetType: "topic",
      targetPublicId: input.topicPublicId,
      nodeId: meta.nodeId,
      beforeState: res.fromStatus,
      afterState: res.toStatus,
      reason,
      now,
    });

    const nodes = await listNodesByIds(db, [meta.nodeId]).catch(() => []);
    const node = nodes[0];
    await publishRealtimeEvent(
      [
        publicTopicChannel(input.topicPublicId),
        publicGlobalChannel(),
        ...(node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : []),
      ],
      "topic.moderated",
      "community",
      {
        action: "trade_dispute_resolve",
        topicPublicId: input.topicPublicId,
        tradeStatus: res.toStatus,
      }
    );

    return res;
  } catch (error) {
    rethrowDiscussionAsModeration(error);
  }
}
