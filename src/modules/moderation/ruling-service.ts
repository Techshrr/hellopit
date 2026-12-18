import { and, count, desc, eq, inArray } from "drizzle-orm";
import { listNodesByIds } from "@/modules/taxonomy";
import type { Database } from "@/shared/db";
import { moderationLogs } from "./schema";

/**
 * 对外公开处罚公示页允许展示的治理动作白名单：
 * 仅包含直接影响社区讨论秩序、账号发言权限、商家经营状态与交易冻结的记录，
 * 排除系统配置变更、分类编排、品牌上传等内部运维操作。
 */
export const PUBLIC_RULING_ACTIONS = [
  "topic_sink",
  "topic_unsink",
  "topic_lock",
  "topic_unlock",
  "topic_hide",
  "reply_hide",
  "legal_purge_topic",
  "legal_purge_reply",
  "trade_dispute_freeze",
  "trade_dispute_resolve",
  "trade_review_hide",
  "account_mute",
  "account_unmute",
  "account_ban_permanent",
  "trust_level_override",
  "trust_level_override_clear",
  "merchant_suspend_from_transaction_report",
  "trade_transaction_governance_freeze_topic",
  "trade_transaction_governance_mute_party",
] as const;

export type PublicRulingAction = (typeof PUBLIC_RULING_ACTIONS)[number];

export const PUBLIC_RULING_ACTION_LABELS: Record<PublicRulingAction, string> = {
  topic_sink: "帖子沉底",
  topic_unsink: "取消沉底",
  topic_lock: "锁定帖子",
  topic_unlock: "解锁帖子",
  topic_hide: "隐藏帖子",
  reply_hide: "隐藏回复",
  legal_purge_topic: "依法清除帖子",
  legal_purge_reply: "依法清除回复",
  trade_dispute_freeze: "争议冻结交易帖",
  trade_dispute_resolve: "解除交易争议冻结",
  trade_review_hide: "隐藏违规交易评价",
  account_mute: "限制发言（禁言）",
  account_unmute: "解除禁言",
  account_ban_permanent: "永久封禁账号",
  trust_level_override: "调整信任等级",
  trust_level_override_clear: "恢复自动信任等级",
  merchant_suspend_from_transaction_report: "暂停商家资格",
  trade_transaction_governance_freeze_topic: "交易异常冻结帖子",
  trade_transaction_governance_mute_party: "交易异常限制发言",
};

const TARGET_TYPE_LABELS: Record<string, string> = {
  topic: "帖子",
  reply: "回复",
  account: "会员账号（已脱敏）",
  merchant: "商家主体",
  trade_review: "交易评价",
  trade_transaction: "交易记录（已脱敏）",
};

const ACTOR_ROLE_LABELS: Record<string, string> = {
  admin: "平台管理员",
  moderator: "社区版主",
  system: "系统规则",
};

const PUBLIC_RULING_ACTION_SET = new Set<string>(PUBLIC_RULING_ACTIONS);

/**
 * 脱敏公开公示中的处罚理由摘要：
 * - 隐藏邮箱、手机号与常见微信号/TG/QQ 联系方式片段（遵守 ADR-0012）
 * - 压缩多余换行并截断至最多 240 字符
 */
export function sanitizePublicRulingReason(raw: string): string {
  const cleaned = raw
    .replace(/\r?\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!cleaned) {
    return "依据社区治理规范处置";
  }

  const redacted = cleaned
    // 邮箱地址
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[邮箱已脱敏]")
    // 中国大陆手机号或长数字串（疑似电话/QQ，保留 6 位以下普通数字如楼层/天数）
    .replace(/(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/g, "[手机号已脱敏]")
    // 显式标签类联系方式：微信 / vx / wx / tg / telegram / qq
    .replace(
      /(?:微信(?:号)?|wx|vx|telegram|tg|qq|扣扣)\s*[:：=]?\s*[@]?[A-Za-z0-9_.-]{4,32}/gi,
      "[联系方式已脱敏]"
    )
    // Telegram @handle 形式（避免误伤纯中文 @提及）
    .replace(/(?:^|[\s，,；;])@[A-Za-z][A-Za-z0-9_]{4,31}/g, (match) =>
      match.replace(/@[A-Za-z][A-Za-z0-9_]{4,31}/, "[联系方式已脱敏]")
    );

  if (redacted.length > 240) {
    return `${redacted.slice(0, 239)}…`;
  }
  return redacted;
}

export interface PublicRulingItem {
  publicId: string;
  action: PublicRulingAction;
  actionLabel: string;
  targetTypeLabel: string;
  targetRef: string;
  nodeName: string | null;
  nodeSlug: string | null;
  actorRoleLabel: string;
  reasonSummary: string;
  createdAt: string;
}

export interface PublicRulingListResult {
  items: PublicRulingItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  availableActions: Array<{ value: PublicRulingAction; label: string }>;
}

/**
 * 面向匿名访客的只读公开处罚公示查询：
 * 严格同源于仅追加的 moderation_logs 表，绝不暴露 actorAccountId、真实用户名或原始状态快照。
 */
export async function listPublicRulings(
  db: Database,
  options: {
    action?: string;
    page?: number;
    pageSize?: number;
  } = {}
): Promise<PublicRulingListResult> {
  const page = Math.max(1, Math.floor(Number(options.page) || 1));
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(options.pageSize) || 20)));
  const offset = (page - 1) * pageSize;

  const trimmedAction = options.action?.trim() ?? "";
  const validFilterAction =
    trimmedAction && PUBLIC_RULING_ACTION_SET.has(trimmedAction)
      ? (trimmedAction as PublicRulingAction)
      : null;

  const whereClause = validFilterAction
    ? eq(moderationLogs.action, validFilterAction)
    : inArray(moderationLogs.action, [...PUBLIC_RULING_ACTIONS]);

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(moderationLogs).where(whereClause),
    db
      .select({
        publicId: moderationLogs.publicId,
        actorRole: moderationLogs.actorRole,
        action: moderationLogs.action,
        targetType: moderationLogs.targetType,
        targetPublicId: moderationLogs.targetPublicId,
        nodeId: moderationLogs.nodeId,
        reason: moderationLogs.reason,
        createdAt: moderationLogs.createdAt,
      })
      .from(moderationLogs)
      .where(and(whereClause))
      .orderBy(desc(moderationLogs.createdAt), desc(moderationLogs.id))
      .limit(pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const nodeIds = Array.from(
    new Set(rows.map((r) => r.nodeId).filter((id): id is number => id !== null))
  );
  const nodeRows = nodeIds.length > 0 ? await listNodesByIds(db, nodeIds).catch(() => []) : [];
  const nodeMap = new Map(nodeRows.map((n) => [n.id, n]));

  const items: PublicRulingItem[] = rows.map((row) => {
    const action = row.action as PublicRulingAction;
    const node = row.nodeId !== null ? nodeMap.get(row.nodeId) : undefined;
    const isSensitiveTarget =
      row.targetType === "account" || row.targetType === "trade_transaction";

    return {
      publicId: row.publicId,
      action,
      actionLabel: PUBLIC_RULING_ACTION_LABELS[action] ?? "社区治理处置",
      targetTypeLabel: TARGET_TYPE_LABELS[row.targetType] ?? "站内对象",
      targetRef: isSensitiveTarget
        ? "已匿名处理"
        : row.targetPublicId.slice(0, 12),
      nodeName: node?.name ?? null,
      nodeSlug: node?.slug ?? null,
      actorRoleLabel: ACTOR_ROLE_LABELS[row.actorRole] ?? "治理团队",
      reasonSummary: sanitizePublicRulingReason(row.reason),
      createdAt: row.createdAt.toISOString(),
    };
  });

  return {
    items,
    page,
    pageSize,
    total,
    totalPages,
    availableActions: PUBLIC_RULING_ACTIONS.map((value) => ({
      value,
      label: PUBLIC_RULING_ACTION_LABELS[value],
    })),
  };
}
