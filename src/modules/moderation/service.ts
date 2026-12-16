import { and, desc, eq, inArray } from "drizzle-orm";
import {
  getReplyModerationMeta,
  getTopicModerationMeta,
  moveTopicNodeSafely,
  setTopicModerationFlags,
} from "@/modules/discussion";
import {
  getAccountEmailContactForNotification,
  getAccountModerationProfile,
  getPublicAuthorsByIds,
  setAccountMuteUntil,
} from "@/modules/identity";
import { getNodeBySlug, listNodesByIds } from "@/modules/taxonomy";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { formatDateTimeInZone } from "@/shared/i18n";
import { enqueueOutboxEvent, type DbOrTx } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  privateAdminChannel,
  privateUserChannel,
  publicGlobalChannel,
  publicNodeChannel,
  publicPinsChannel,
  publicTabChannel,
  publicTopicChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { ModerationError } from "./errors";
import {
  assertAdminRole,
  assertCanModerateAccount,
  assertCanModerateNode,
  assertStaffRole,
  getModeratorNodeScopes,
  type ModerationActor,
} from "./permissions";
import { moderationLogs, nodeModerators, reports } from "./schema";

export interface PublicReportItem {
  publicId: string;
  targetType: string;
  targetPublicId: string;
  nodeId: number | null;
  category: string | null;
  relatedTopicPublicId: string | null;
  relatedMerchantPublicId: string | null;
  reporterVisibleStatus: string | null;
  publicSummary: string;
  reason: string;
  status: string;
  resolutionNote: string;
  reporterUsername: string | null;
  reporterDisplayName: string;
  createdAt: string;
  handledAt: string | null;
}

export interface PublicModerationLogItem {
  publicId: string;
  actorRole: string;
  actorUsername: string | null;
  actorDisplayName: string;
  action: string;
  targetType: string;
  targetPublicId: string;
  nodeId: number | null;
  beforeState: string;
  afterState: string;
  reason: string;
  createdAt: string;
}

export async function enqueueModerationEmail(
  tx: DbOrTx,
  db: Database,
  input: {
    eventType: string;
    idempotencyKey: string;
    recipientAccountId: number;
    variablesBuilder: (contact: {
      locale: string;
      timeZone: string;
    }) => Record<string, string | number | boolean>;
    now?: Date;
  }
): Promise<void> {
  const contact = await getAccountEmailContactForNotification(db, input.recipientAccountId);
  if (!contact || !contact.email || !contact.emailVerified) return;
  const now = input.now ?? systemClock.now();
  await enqueueOutboxEvent(tx, {
    eventType: input.eventType,
    idempotencyKey: input.idempotencyKey,
    payload: {
      to: contact.email,
      recipientAccountId: input.recipientAccountId,
      locale: contact.locale,
      timeZone: contact.timeZone,
      variables: input.variablesBuilder({
        locale: contact.locale,
        timeZone: contact.timeZone,
      }),
    },
    clock: { now: () => now, nowMs: () => now.getTime() },
  });
}

export async function appendModerationLog(
  db: Pick<Database, "insert">,
  input: {
    actorAccountId: number;
    actorRole: "moderator" | "admin";
    action: string;
    targetType:
      | "topic"
      | "reply"
      | "account"
      | "report"
      | "node"
      | "tab"
      | "invite_code"
      | "config"
      | "email_allowlist"
      | "legal_document"
      | "jurisdiction"
      | "privacy_request"
      | "merchant"
      | "merchant_application"
      | "trade_transaction"
      | "trade_review";
    targetPublicId: string;
    nodeId?: number | null;
    beforeState?: string;
    afterState?: string;
    reason: string;
    now?: Date;
  }
): Promise<string> {
  const now = input.now ?? systemClock.now();
  return withPublicIdCollisionRetry(async (publicId) => {
    await db.insert(moderationLogs).values({
      publicId,
      actorAccountId: input.actorAccountId,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetPublicId: input.targetPublicId,
      nodeId: input.nodeId ?? null,
      beforeState: input.beforeState ?? "",
      afterState: input.afterState ?? "",
      reason: input.reason.trim(),
      createdAt: now,
    });
    return publicId;
  });
}

/**
 * 任何已激活 Member 提交举报（支持 Topic、Reply 与 Trade Topic）。
 */
export async function createReport(
  db: Database,
  input: {
    reporterAccountId: number;
    targetType: "topic" | "reply";
    targetPublicId: string;
    reason: string;
    now?: Date;
  }
): Promise<{ publicId: string; status: string }> {
  const reason = input.reason.trim();
  if (reason.length < 2 || reason.length > 500) {
    throw new ModerationError("INVALID_REASON", 400, "举报原因需在 2 到 500 字符之间");
  }

  const now = input.now ?? systemClock.now();
  let nodeId: number | null = null;

  if (input.targetType === "topic") {
    const meta = await getTopicModerationMeta(db, input.targetPublicId);
    if (!meta || meta.status === "purged") {
      throw new ModerationError("TARGET_NOT_FOUND", 404, "被举报的 Topic 不存在");
    }
    nodeId = meta.nodeId;
  } else {
    const meta = await getReplyModerationMeta(db, input.targetPublicId);
    if (!meta || meta.status === "purged") {
      throw new ModerationError("TARGET_NOT_FOUND", 404, "被举报的回复不存在");
    }
    nodeId = meta.nodeId;
  }

  return withPublicIdCollisionRetry(async (publicId) => {
    await db.insert(reports).values({
      publicId,
      reporterAccountId: input.reporterAccountId,
      targetType: input.targetType,
      targetPublicId: input.targetPublicId,
      nodeId,
      reason,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });
    return { publicId, status: "pending" };
  }).then(async (res) => {
    await publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
      queue: "reports",
      action: "created",
      reportPublicId: res.publicId,
    });
    return res;
  });
}

export async function listReports(
  db: Database,
  actor: ModerationActor,
  options: {
    status?: "pending" | "under_review" | "needs_info" | "resolved" | "dismissed";
    limit?: number;
  } = {}
): Promise<PublicReportItem[]> {
  const staffRole = assertStaffRole(actor);
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));

  const conditions = [];
  if (options.status) {
    conditions.push(eq(reports.status, options.status));
  }

  if (staffRole === "moderator") {
    const scopes = await getModeratorNodeScopes(db, actor.accountId);
    if (scopes !== null) {
      conditions.push(inArray(reports.nodeId, scopes));
    }
  }

  const rows = await db
    .select()
    .from(reports)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(reports.createdAt), desc(reports.id))
    .limit(limit);

  const reporterIds = Array.from(new Set(rows.map((r) => r.reporterAccountId)));
  const authorMap =
    reporterIds.length > 0 ? await getPublicAuthorsByIds(db, reporterIds) : new Map();

  return rows.map((row) => {
    const reporter = authorMap.get(row.reporterAccountId);
    return {
      publicId: row.publicId,
      targetType: row.targetType,
      targetPublicId: row.targetPublicId,
      nodeId: row.nodeId,
      category: row.category,
      relatedTopicPublicId: row.relatedTopicPublicId,
      relatedMerchantPublicId: row.relatedMerchantPublicId,
      reporterVisibleStatus: row.reporterVisibleStatus,
      publicSummary: row.publicSummary,
      reason: row.reason,
      status: row.status,
      resolutionNote: row.resolutionNote,
      reporterUsername: reporter?.username ?? null,
      reporterDisplayName: reporter?.displayName ?? "已注销用户",
      createdAt: row.createdAt.toISOString(),
      handledAt: row.handledAt ? row.handledAt.toISOString() : null,
    };
  });
}

export async function resolveReport(
  db: Database,
  actor: ModerationActor,
  input: {
    reportPublicId: string;
    resolutionStatus: "resolved" | "dismissed";
    note: string;
    publicSummary?: string;
    appUrl?: string;
    now?: Date;
  }
): Promise<{ publicId: string; status: string; reporterVisibleStatus: string }> {
  const now = input.now ?? systemClock.now();
  const note = input.note.trim();
  if (note.length === 0) {
    throw new ModerationError("INVALID_REASON", 400, "处理举报必须填写审核结论");
  }
  const cleanPublicSummary = input.publicSummary?.trim() ?? "";
  if (cleanPublicSummary.length > 300) {
    throw new ModerationError("INVALID_PUBLIC_SUMMARY", 400, "对外公开结论摘要不得超过 300 字符");
  }

  const existing = await db
    .select()
    .from(reports)
    .where(eq(reports.publicId, input.reportPublicId))
    .limit(1);
  const report = existing[0];
  if (!report) {
    throw new ModerationError("REPORT_NOT_FOUND", 404, "举报记录不存在");
  }

  const staffRole =
    report.nodeId !== null
      ? await assertCanModerateNode(db, actor, report.nodeId)
      : assertStaffRole(actor);

  const visibleStatus =
    input.resolutionStatus === "resolved" ? "resolved_action_taken" : "closed_no_action";
  const outcomeSummary =
    cleanPublicSummary ||
    (input.resolutionStatus === "resolved"
      ? "举报核查已完成，相关对象已依据社区治理规范处置（平台治理不裁定现实合同责任）。"
      : "举报核查已完成，经评估暂未发现需进一步社区治理处置的情形。");
  const appUrl = (input.appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");

  await db.transaction(async (tx) => {
    await tx
      .update(reports)
      .set({
        status: input.resolutionStatus,
        reporterVisibleStatus: visibleStatus,
        publicSummary: outcomeSummary,
        handledByAccountId: actor.accountId,
        resolutionNote: note,
        handledAt: now,
        updatedAt: now,
      })
      .where(eq(reports.id, report.id));

    await appendModerationLog(tx, {
      actorAccountId: actor.accountId,
      actorRole: staffRole,
      action: `report_${input.resolutionStatus}`,
      targetType: "report",
      targetPublicId: report.publicId,
      nodeId: report.nodeId,
      beforeState: report.status,
      afterState: input.resolutionStatus,
      reason: note,
      now,
    });

    await enqueueModerationEmail(tx, db, {
      eventType: "moderation.report.resolved.v1",
      idempotencyKey: `mod-report-resolved:${report.publicId}:${now.getTime()}`,
      recipientAccountId: report.reporterAccountId,
      now,
      variablesBuilder: ({ locale, timeZone }) => ({
        reportPublicId: report.publicId,
        outcomeSummary,
        resolvedAtFormatted: formatDateTimeInZone(now, { locale, timeZone }),
        myReportsUrl: `${appUrl}/moderation/my-reports`,
      }),
    });
  });

  await Promise.all([
    publishRealtimeEvent(privateAdminChannel(), "admin.queue_updated", "admin", {
      queue: "reports",
      action: input.resolutionStatus,
      reportPublicId: report.publicId,
    }),
    publishRealtimeEvent(
      privateUserChannel(report.reporterAccountId),
      "trade.report_updated",
      "user",
      {
        reportPublicId: report.publicId,
        status: input.resolutionStatus,
        reporterVisibleStatus: visibleStatus,
      }
    ),
  ]);

  return {
    publicId: report.publicId,
    status: input.resolutionStatus,
    reporterVisibleStatus: visibleStatus,
  };
}

export type TopicFlagModerationAction =
  | "pin"
  | "unpin"
  | "sink"
  | "unsink"
  | "lock"
  | "unlock";

export async function moderateTopicFlag(
  db: Database,
  actor: ModerationActor,
  input: {
    topicPublicId: string;
    action: TopicFlagModerationAction;
    reason: string;
    pinScope?: "global" | "node";
    pinPriority?: number;
    pinExpiresAt?: Date | null;
    now?: Date;
  }
): Promise<{ ok: true; action: TopicFlagModerationAction }> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ModerationError("INVALID_REASON", 400, "治理操作必须填写理由");
  }

  const meta = await getTopicModerationMeta(db, input.topicPublicId);
  if (!meta || meta.status === "purged") {
    throw new ModerationError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
  }

  const staffRole = await assertCanModerateNode(db, actor, meta.nodeId);
  if (input.action === "pin" && input.pinScope === "global" && staffRole !== "admin") {
    throw new ModerationError("ADMIN_REQUIRED", 403, "仅管理员可设置全站置顶");
  }
  if (input.action === "unpin" && meta.pinScope === "global" && staffRole !== "admin") {
    throw new ModerationError("ADMIN_REQUIRED", 403, "仅管理员可取消全站置顶");
  }

  const now = input.now ?? systemClock.now();
  if (input.pinExpiresAt && input.pinExpiresAt.getTime() <= now.getTime()) {
    throw new ModerationError("INVALID_PIN_EXPIRY", 400, "置顶有效期必须晚于当前时间");
  }

  const patch =
    input.action === "pin"
      ? {
          isPinned: true,
          pinScope: input.pinScope ?? "node",
          pinPriority: input.pinPriority ?? 0,
          pinExpiresAt: input.pinExpiresAt ?? null,
        }
      : input.action === "unpin"
        ? { isPinned: false }
        : input.action === "sink"
          ? { isSunk: true }
          : input.action === "unsink"
            ? { isSunk: false }
            : input.action === "lock"
              ? { isLocked: true }
              : { isLocked: false };

  const updated = await setTopicModerationFlags(db, {
    topicPublicId: input.topicPublicId,
    ...patch,
    now,
  });

  await appendModerationLog(db, {
    actorAccountId: actor.accountId,
    actorRole: staffRole,
    action: `topic_${input.action}`,
    targetType: "topic",
    targetPublicId: input.topicPublicId,
    nodeId: updated.nodeId,
    beforeState: JSON.stringify(updated.before),
    afterState: JSON.stringify(updated.after),
    reason,
    now,
  });

  const nodes = await listNodesByIds(db, [updated.nodeId]).catch(() => []);
  const node = nodes[0];
  const nodeChannels = node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : [];

  if (input.action === "pin" || input.action === "unpin") {
    await publishRealtimeEvent(
      [publicPinsChannel(), publicGlobalChannel(), publicTopicChannel(input.topicPublicId), ...nodeChannels],
      "topic.pin_changed",
      "community",
      {
        action: input.action,
        topicPublicId: input.topicPublicId,
        isPinned: input.action === "pin",
        pinScope: updated.after.pinScope,
        pinPriority: updated.after.pinPriority,
      }
    );
  } else {
    await publishRealtimeEvent(
      [publicTopicChannel(input.topicPublicId), publicGlobalChannel(), ...nodeChannels],
      "topic.moderated",
      "community",
      {
        action: input.action,
        topicPublicId: input.topicPublicId,
        isSunk: updated.after.isSunk,
        isLocked: updated.after.isLocked,
      }
    );
  }

  return { ok: true, action: input.action };
}

/**
 * 移动 Topic 到其他 Node：
 * 校验操作者在源 Node 与目标 Node 均有权；调用 Discussion.moveTopicNodeSafely 严格保持普通贴/Trade Topic 元数据不变量。
 */
export async function moderateMoveTopicNode(
  db: Database,
  actor: ModerationActor,
  input: {
    topicPublicId: string;
    targetNodeSlug: string;
    reason: string;
    now?: Date;
  }
): Promise<{
  topicPublicId: string;
  previousNodeId: number;
  targetNodeId: number;
  topicType: string;
}> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ModerationError("INVALID_REASON", 400, "移动节点必须填写原因");
  }

  const [meta, targetNode] = await Promise.all([
    getTopicModerationMeta(db, input.topicPublicId),
    getNodeBySlug(db, input.targetNodeSlug),
  ]);
  if (!meta || meta.status === "purged") {
    throw new ModerationError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
  }
  if (!targetNode) {
    throw new ModerationError("NODE_NOT_FOUND", 404, "目标 Node 不存在或尚未启用");
  }

  const staffRole = await assertCanModerateNode(db, actor, meta.nodeId);
  await assertCanModerateNode(db, actor, targetNode.id);

  const now = input.now ?? systemClock.now();
  const moved = await moveTopicNodeSafely(db, {
    topicPublicId: input.topicPublicId,
    targetNodeId: targetNode.id,
    now,
  });

  await appendModerationLog(db, {
    actorAccountId: actor.accountId,
    actorRole: staffRole,
    action: "topic_move_node",
    targetType: "topic",
    targetPublicId: input.topicPublicId,
    nodeId: targetNode.id,
    beforeState: `node:${moved.previousNodeId}`,
    afterState: `node:${moved.targetNodeId}`,
    reason,
    now,
  });

  const prevNodes = await listNodesByIds(db, [moved.previousNodeId]).catch(() => []);
  const prevNode = prevNodes[0];
  const channels = [
    publicTopicChannel(input.topicPublicId),
    publicGlobalChannel(),
    publicNodeChannel(targetNode.slug),
    publicTabChannel(targetNode.tabSlug),
    ...(prevNode ? [publicNodeChannel(prevNode.slug), publicTabChannel(prevNode.tabSlug)] : []),
  ];
  await publishRealtimeEvent(channels, "topic.moderated", "community", {
    action: "moved",
    topicPublicId: input.topicPublicId,
    previousNodeSlug: prevNode?.slug ?? null,
    targetNodeSlug: targetNode.slug,
  });
  if (meta.isPinned) {
    await publishRealtimeEvent([publicPinsChannel(), ...channels], "topic.pin_changed", "community", {
      action: "moved",
      topicPublicId: input.topicPublicId,
    });
  }

  return {
    topicPublicId: moved.topicPublicId,
    previousNodeId: moved.previousNodeId,
    targetNodeId: moved.targetNodeId,
    topicType: moved.topicType,
  };
}

export async function moderateMuteAccount(
  db: Database,
  actor: ModerationActor,
  input: {
    targetAccountPublicId: string;
    durationHours: number;
    reason: string;
    appUrl?: string;
    now?: Date;
  }
): Promise<{ targetPublicId: string; mutedUntil: string | null }> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new ModerationError("INVALID_REASON", 400, "禁言操作必须填写理由");
  }
  if (!Number.isFinite(input.durationHours) || input.durationHours < 0 || input.durationHours > 24 * 365) {
    throw new ModerationError("INVALID_DURATION", 400, "禁言时长不合法");
  }

  const target = await getAccountModerationProfile(db, input.targetAccountPublicId);
  if (!target) {
    throw new ModerationError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
  }

  const staffRole = assertCanModerateAccount(actor, target.role, target.accountId);
  const now = input.now ?? systemClock.now();
  const nextMutedUntil =
    input.durationHours === 0
      ? null
      : new Date(now.getTime() + Math.round(input.durationHours * 3600 * 1000));

  const updated = await setAccountMuteUntil(db, {
    accountId: target.accountId,
    mutedUntil: nextMutedUntil,
    now,
  });

  await appendModerationLog(db, {
    actorAccountId: actor.accountId,
    actorRole: staffRole,
    action: input.durationHours === 0 ? "account_unmute" : "account_mute",
    targetType: "account",
    targetPublicId: target.publicId,
    beforeState: updated.previousMutedUntil ? updated.previousMutedUntil.toISOString() : "none",
    afterState: updated.mutedUntil ? updated.mutedUntil.toISOString() : "none",
    reason,
    now,
  });

  if (input.durationHours > 0) {
    const appUrl = (input.appUrl ?? getEnv().APP_URL).replace(/\/+$/, "");
    await enqueueModerationEmail(db, db, {
      eventType: "moderation.governance.notified.v1",
      idempotencyKey: `mod-gov-mute:${target.publicId}:${now.getTime()}`,
      recipientAccountId: target.accountId,
      now,
      variablesBuilder: () => ({
        targetTypeLabel: "社区账号",
        actionSummary: `限制互动发言 ${Math.round(input.durationHours)} 小时`,
        reasonSummary: reason,
        appealOrSupportUrl: `${appUrl}/legal/privacy-requests`,
      }),
    });
  }

  return {
    targetPublicId: target.publicId,
    mutedUntil: updated.mutedUntil ? updated.mutedUntil.toISOString() : null,
  };
}

export async function assignNodeModerator(
  db: Database,
  actor: ModerationActor,
  input: {
    targetAccountPublicId: string;
    nodeSlug: string;
    revoke?: boolean;
    reason: string;
    now?: Date;
  }
): Promise<{ ok: true }> {
  assertAdminRole(actor);
  const [target, node] = await Promise.all([
    getAccountModerationProfile(db, input.targetAccountPublicId),
    getNodeBySlug(db, input.nodeSlug),
  ]);
  if (!target) {
    throw new ModerationError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
  }
  if (!node) {
    throw new ModerationError("NODE_NOT_FOUND", 404, "目标 Node 不存在");
  }

  const now = input.now ?? systemClock.now();
  if (input.revoke) {
    await db
      .delete(nodeModerators)
      .where(
        and(
          eq(nodeModerators.accountId, target.accountId),
          eq(nodeModerators.nodeId, node.id)
        )
      );
  } else {
    await db
      .insert(nodeModerators)
      .values({
        accountId: target.accountId,
        nodeId: node.id,
        grantedByAccountId: actor.accountId,
        createdAt: now,
      })
      .onConflictDoNothing({
        target: [nodeModerators.accountId, nodeModerators.nodeId],
      });
  }

  await appendModerationLog(db, {
    actorAccountId: actor.accountId,
    actorRole: "admin",
    action: input.revoke ? "node_moderator_revoke" : "node_moderator_grant",
    targetType: "account",
    targetPublicId: target.publicId,
    nodeId: node.id,
    beforeState: input.revoke ? node.slug : "",
    afterState: input.revoke ? "" : node.slug,
    reason: input.reason,
    now,
  });

  return { ok: true };
}

export async function listModerationLogs(
  db: Database,
  actor: ModerationActor,
  options: {
    targetType?: string;
    targetPublicId?: string;
    action?: string;
    limit?: number;
  } = {}
): Promise<PublicModerationLogItem[]> {
  assertStaffRole(actor);
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));

  const conditions = [];
  if (options.targetType?.trim()) {
    conditions.push(eq(moderationLogs.targetType, options.targetType.trim()));
  }
  if (options.targetPublicId?.trim()) {
    conditions.push(eq(moderationLogs.targetPublicId, options.targetPublicId.trim()));
  }
  if (options.action?.trim()) {
    conditions.push(eq(moderationLogs.action, options.action.trim()));
  }

  const rows = await db
    .select()
    .from(moderationLogs)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(moderationLogs.createdAt), desc(moderationLogs.id))
    .limit(limit);

  const actorIds = Array.from(new Set(rows.map((r) => r.actorAccountId)));
  const authorMap =
    actorIds.length > 0 ? await getPublicAuthorsByIds(db, actorIds) : new Map();

  return rows.map((row) => {
    const act = authorMap.get(row.actorAccountId);
    return {
      publicId: row.publicId,
      actorRole: row.actorRole,
      actorUsername: act?.username ?? null,
      actorDisplayName: act?.displayName ?? "系统管理员",
      action: row.action,
      targetType: row.targetType,
      targetPublicId: row.targetPublicId,
      nodeId: row.nodeId,
      beforeState: row.beforeState,
      afterState: row.afterState,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

/**
 * 供个人数据导出 Worker 使用的本人发起举报快照：
 * 严格禁止选出内部审核笔记 resolutionNote 及其他用户的隐私资料。
 */
export async function listOwnReportsForPrivacyExport(
  db: Database,
  reporterAccountId: number
) {
  const rows = await db
    .select({
      publicId: reports.publicId,
      targetType: reports.targetType,
      targetPublicId: reports.targetPublicId,
      reason: reports.reason,
      status: reports.status,
      createdAt: reports.createdAt,
      handledAt: reports.handledAt,
    })
    .from(reports)
    .where(eq(reports.reporterAccountId, reporterAccountId))
    .orderBy(desc(reports.createdAt));

  return rows.map((row) => ({
    publicId: row.publicId,
    targetType: row.targetType,
    targetPublicId: row.targetPublicId,
    reason: row.reason,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt ? row.handledAt.toISOString() : null,
  }));
}
