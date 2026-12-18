import { and, asc, desc, eq, ne } from "drizzle-orm";
import {
  assertAccountNotMuted,
  getPublicAuthorsByIds,
  IdentityError,
  type PublicAuthorSummary,
} from "@/modules/identity";
import { markMediaAssetsReferenced } from "@/modules/media";
import { listNodesByIds } from "@/modules/taxonomy";
import { systemClock } from "@/shared/clock";
import {
  ANTI_FLOOD_POLICY_CONFIG_KEY,
  computeAntiFloodCooldownSeconds,
  formatCooldownDurationCn,
  matchAntiFloodTriggerWord,
  resolveEffectiveAntiFloodPolicy,
  type AntiFloodPolicyConfig,
} from "@/shared/config/anti-flood";
import { getSystemConfig } from "@/shared/config/system-config-store";
import type { Database } from "@/shared/db";
import { enqueueOutboxEvent } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  publicGlobalChannel,
  publicNodeChannel,
  publicTabChannel,
  publicTopicChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { DiscussionError } from "./errors";
import { listAppendsByTargets, type PublicAppendItem } from "./lifecycle-service";
import { enhanceDiscussionRefsHtml, renderSafeMarkdown } from "./markdown";
import { replies, topics } from "./schema";
import { syncReplySearchIndex } from "./search-sync";
import type { DiscussionDeps } from "./service";

export interface PublicReplyItem {
  publicId: string;
  floor: number;
  status: string;
  upvoteCount: number;
  bodyMarkdown: string;
  bodyHtml: string;
  editedAt: string | null;
  withdrawnAt: string | null;
  createdAt: string;
  author: PublicAuthorSummary;
  appends: PublicAppendItem[];
}

export interface ReplyPageResult {
  items: PublicReplyItem[];
  page: number;
  pageSize: number;
  totalFloors: number;
  totalPages: number;
}

export function resolveFloorPage(floor: number, pageSize = 50): number {
  const safeSize = Math.max(1, pageSize);
  if (!Number.isFinite(floor) || floor <= 0) {
    return 1;
  }
  return Math.max(1, Math.ceil(floor / safeSize));
}

function toPublicReplyItem(
  row: typeof replies.$inferSelect,
  authorMap: Map<number, PublicAuthorSummary>,
  appendsMap?: Map<number, PublicAppendItem[]>
): PublicReplyItem {
  const author = authorMap.get(row.authorAccountId) ?? {
    accountId: row.authorAccountId,
    publicId: "unknown00000",
    username: null,
    displayName: "已注销用户",
    trustLevel: 0,
    deleted: true,
    banned: false,
  };

  if (row.status === "withdrawn" || row.status === "hidden" || row.status === "purged") {
    const bodyHtml =
      row.status === "withdrawn"
        ? '<p class="hp-withdrawn">该楼层内容已被作者撤回</p>'
        : row.status === "hidden"
          ? '<p class="hp-hidden">该楼层因违规已被隐藏。</p>'
          : '<p class="hp-purged">该楼层内容已依法清除。</p>';
    const safeAuthor =
      row.status === "purged"
        ? {
            accountId: 0,
            publicId: "purged000000",
            username: null,
            displayName: "已清除",
            trustLevel: 0,
            deleted: true,
            banned: false,
          }
        : author;

    return {
      publicId: row.publicId,
      floor: row.floor,
      status: row.status,
      upvoteCount: row.upvoteCount,
      bodyMarkdown: "",
      bodyHtml,
      editedAt: row.editedAt ? row.editedAt.toISOString() : null,
      withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      author: safeAuthor,
      appends: [],
    };
  }

  return {
    publicId: row.publicId,
    floor: row.floor,
    status: row.status,
    upvoteCount: row.upvoteCount,
    bodyMarkdown: row.bodyMarkdown,
    bodyHtml: row.bodyHtml,
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    author,
    appends: appendsMap?.get(row.id) ?? [],
  };
}

/**
 * 发布线性楼层回复：
 * - 在 PostgreSQL 事务内对目标 topics 行加 SELECT ... FOR UPDATE 锁；
 * - 通过 topics.max_floor + 1 原子递增分配楼层，联合唯一约束 (topic_id, floor) 兜底（严禁 MAX(floor)+1）；
 * - 连续自顶冷却窗口内不更新 last_active_at，防止刷屏无意义顶帖。
 */
export async function createReply(
  deps: DiscussionDeps,
  input: {
    topicPublicId: string;
    authorAccountId: number;
    authorTrustLevel: number;
    bodyMarkdown: string;
    mediaAssetPublicIds?: string[];
  }
): Promise<{ reply: PublicReplyItem; bumped: boolean }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const bodyMarkdown = input.bodyMarkdown.trim();

  if (bodyMarkdown.length < 1 || bodyMarkdown.length > 20_000) {
    throw new DiscussionError("INVALID_BODY", 400, "回复正文不能为空且不得超过 20,000 字符");
  }

  try {
    await assertAccountNotMuted(deps.db, input.authorAccountId, now);
  } catch (err) {
    if (err instanceof IdentityError) {
      throw new DiscussionError(err.code, err.status, err.message);
    }
    throw err;
  }

  // 防灌水冷却校验与词级匹配必须在打开 PostgreSQL FOR UPDATE 锁之前完成，避免无意义锁竞争
  const cooldownKey = `discussion:anti_flood:cooldown:${input.authorAccountId}`;
  try {
    const remainingTtl = await deps.redis.ttl(cooldownKey);
    if (remainingTtl > 0) {
      throw new DiscussionError(
        "ANTI_FLOOD_COOLDOWN",
        429,
        `您当前处于防灌水冷却中，请在 ${formatCooldownDurationCn(remainingTtl)} 后再试`
      );
    }
  } catch (err) {
    if (err instanceof DiscussionError) {
      throw err;
    }
    console.warn("[discussion] anti-flood Redis cooldown check degraded:", err);
  }

  const storedAntiFloodRaw = deps.antiFloodPolicy
    ? deps.antiFloodPolicy
    : await getSystemConfig<Partial<AntiFloodPolicyConfig>>(
        deps.db,
        ANTI_FLOOD_POLICY_CONFIG_KEY
      ).catch(() => null);
  const antiFloodPolicy = resolveEffectiveAntiFloodPolicy(storedAntiFloodRaw);

  if (antiFloodPolicy.enabled && antiFloodPolicy.triggerWords.length > 0) {
    const trustExempt =
      antiFloodPolicy.exemptMinTrustLevel !== null &&
      input.authorTrustLevel >= antiFloodPolicy.exemptMinTrustLevel;

    if (!trustExempt) {
      const matchedWord = matchAntiFloodTriggerWord(
        bodyMarkdown,
        antiFloodPolicy.triggerWords
      );
      if (matchedWord) {
        const previewRows = await deps.db
          .select({ nodeId: topics.nodeId })
          .from(topics)
          .where(eq(topics.publicId, input.topicPublicId))
          .limit(1);
        const previewNodeId = previewRows[0]?.nodeId;
        let nodeExempt = false;
        if (previewNodeId !== undefined && antiFloodPolicy.exemptNodeSlugs.length > 0) {
          const previewNodes = await listNodesByIds(deps.db, [previewNodeId]).catch(() => []);
          const nodeSlug = previewNodes[0]?.slug;
          if (nodeSlug && antiFloodPolicy.exemptNodeSlugs.includes(nodeSlug)) {
            nodeExempt = true;
          }
        }

        if (!nodeExempt) {
          const strikesKey = `discussion:anti_flood:strikes:${input.authorAccountId}`;
          let strikes = 1;
          try {
            strikes = await deps.redis.incr(strikesKey);
            await deps.redis.expire(strikesKey, 86_400);
          } catch (err) {
            console.warn("[discussion] anti-flood Redis strikes degraded:", err);
          }
          const cooldownSeconds = computeAntiFloodCooldownSeconds(strikes, antiFloodPolicy);
          try {
            await deps.redis.set(cooldownKey, "1", "EX", cooldownSeconds);
          } catch (err) {
            console.warn("[discussion] anti-flood Redis cooldown write degraded:", err);
          }
          throw new DiscussionError(
            "ANTI_FLOOD_TRIGGERED",
            429,
            `检测到低信息量灌水回复（「${matchedWord}」），请补充具体观点；本次已触发回复冷却 ${formatCooldownDurationCn(cooldownSeconds)}`
          );
        }
      }
    }
  }

  const rendered = renderSafeMarkdown(bodyMarkdown, {
    appOrigin: deps.appUrl,
    mediaOrigin: deps.mediaPublicBaseUrl,
  });

  if (input.authorTrustLevel <= 0) {
    const allowExternal = deps.tl0AllowExternalLinks ?? false;
    if (!allowExternal && rendered.externalLinkCount > 0) {
      throw new DiscussionError(
        "TL0_EXTERNAL_LINK_RESTRICTED",
        403,
        "TL0 新手成员暂不允许在回复中发布外部链接"
      );
    }
  }

  const enhancedHtml = await enhanceDiscussionRefsHtml(rendered.html, deps.db);
  const cooldownMin = deps.replySelfBumpCooldownMinutes ?? 10;
  const cooldownMs = cooldownMin * 60 * 1000;

  const created = await withPublicIdCollisionRetry(async (publicId) => {
    return deps.db.transaction(async (tx) => {
      const lockedTopics = await tx
        .select()
        .from(topics)
        .where(eq(topics.publicId, input.topicPublicId))
        .for("update")
        .limit(1);

      const topic = lockedTopics[0];
      if (!topic || topic.status !== "active") {
        throw new DiscussionError("TOPIC_NOT_FOUND", 404, "目标 Topic 不存在或当前不可回复");
      }
      if (topic.isLocked) {
        throw new DiscussionError("TOPIC_LOCKED", 403, "该 Topic 已被锁定，暂不允许新增回复");
      }

      const nextFloor = topic.maxFloor + 1;

      let lastSpeakerId = topic.authorAccountId;
      if (topic.maxFloor > 0) {
        const lastReply = await tx
          .select({ authorAccountId: replies.authorAccountId })
          .from(replies)
          .where(and(eq(replies.topicId, topic.id), eq(replies.floor, topic.maxFloor)))
          .limit(1);
        if (lastReply[0]) {
          lastSpeakerId = lastReply[0].authorAccountId;
        }
      }

      const isSelfConsecutive = lastSpeakerId === input.authorAccountId;
      const withinSelfBumpCooldown =
        now.getTime() - topic.lastActiveAt.getTime() < cooldownMs;
      const bumped = !topic.isSunk && !(isSelfConsecutive && withinSelfBumpCooldown);

      const insertedReplies = await tx
        .insert(replies)
        .values({
          publicId,
          topicId: topic.id,
          floor: nextFloor,
          authorAccountId: input.authorAccountId,
          bodyMarkdown,
          bodyHtml: enhancedHtml,
          status: "active",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const replyRow = insertedReplies[0]!;

      await tx
        .update(topics)
        .set({
          maxFloor: nextFloor,
          replyCount: topic.replyCount + 1,
          lastActiveAt: bumped ? now : topic.lastActiveAt,
          updatedAt: now,
        })
        .where(eq(topics.id, topic.id));

      if (input.mediaAssetPublicIds && input.mediaAssetPublicIds.length > 0) {
        await markMediaAssetsReferenced(tx, {
          assetPublicIds: input.mediaAssetPublicIds,
          uploaderAccountId: input.authorAccountId,
          targetType: "reply",
          targetId: replyRow.id,
        });
      }

      await enqueueOutboxEvent(tx, {
        eventType: "notification.reply_created",
        idempotencyKey: `reply_notify:${replyRow.publicId}`,
        payload: {
          topicId: topic.id,
          topicPublicId: topic.publicId,
          topicTitle: topic.title,
          topicAuthorAccountId: topic.authorAccountId,
          replyPublicId: replyRow.publicId,
          floor: replyRow.floor,
          replyAuthorAccountId: input.authorAccountId,
          bodyMarkdown,
        },
        clock,
      });

      return {
        replyRow,
        bumped,
        topicNodeId: topic.nodeId,
        topicReplyCount: topic.replyCount + 1,
        topicLastActiveAt: (bumped ? now : topic.lastActiveAt).toISOString(),
      };
    });
  });

  await syncReplySearchIndex(deps.db, created.replyRow.id);

  const [authorMap, nodes] = await Promise.all([
    getPublicAuthorsByIds(deps.db, [input.authorAccountId]),
    listNodesByIds(deps.db, [created.topicNodeId]).catch(() => []),
  ]);
  const reply = toPublicReplyItem(created.replyRow, authorMap);
  const node = nodes[0];
  const channels = [
    publicTopicChannel(input.topicPublicId),
    publicGlobalChannel(),
    ...(node ? [publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)] : []),
  ];
  await publishRealtimeEvent(
    channels,
    "topic.reply_created",
    "community",
    {
      topicPublicId: input.topicPublicId,
      replyPublicId: reply.publicId,
      floor: reply.floor,
      replyCount: created.topicReplyCount,
      lastActiveAt: created.topicLastActiveAt,
      authorUsername: reply.author.username,
    },
    deps.redis
  );

  return {
    reply,
    bumped: created.bumped,
  };
}

export async function listTopicReplies(
  db: Database,
  options: {
    topicPublicId: string;
    page?: number;
    pageSize?: number;
  }
): Promise<ReplyPageResult> {
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 50));
  const requestedPage = Math.max(1, options.page ?? 1);

  const topicRows = await db
    .select({ id: topics.id, maxFloor: topics.maxFloor, status: topics.status })
    .from(topics)
    .where(
      and(
        eq(topics.publicId, options.topicPublicId),
        ne(topics.status, "hidden"),
        ne(topics.status, "purged")
      )
    )
    .limit(1);

  const topic = topicRows[0];
  if (!topic) {
    throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
  }

  const totalFloors = topic.maxFloor;
  const totalPages = Math.max(1, Math.ceil(totalFloors / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select()
    .from(replies)
    .where(eq(replies.topicId, topic.id))
    .orderBy(asc(replies.floor))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const visibleAuthorIds = rows
    .filter((r) => r.status !== "purged")
    .map((r) => r.authorAccountId);
  const activeReplyIds = rows.filter((r) => r.status === "active").map((r) => r.id);
  const [authorMap, appendsMap] = await Promise.all([
    visibleAuthorIds.length > 0
      ? getPublicAuthorsByIds(db, visibleAuthorIds)
      : Promise.resolve(new Map<number, PublicAuthorSummary>()),
    listAppendsByTargets(db, "reply", activeReplyIds),
  ]);

  return {
    items: rows.map((row) => toPublicReplyItem(row, authorMap, appendsMap)),
    page,
    pageSize,
    totalFloors,
    totalPages,
  };
}

export async function getReplyByFloor(
  db: Database,
  input: { topicPublicId: string; floor: number }
): Promise<PublicReplyItem | null> {
  if (!Number.isInteger(input.floor) || input.floor <= 0) {
    return null;
  }

  const topicRows = await db
    .select({ id: topics.id, status: topics.status })
    .from(topics)
    .where(
      and(
        eq(topics.publicId, input.topicPublicId),
        ne(topics.status, "hidden"),
        ne(topics.status, "purged")
      )
    )
    .limit(1);

  const topic = topicRows[0];
  if (!topic) {
    return null;
  }

  const rows = await db
    .select()
    .from(replies)
    .where(and(eq(replies.topicId, topic.id), eq(replies.floor, input.floor)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  const [authorMap, appendsMap] = await Promise.all([
    row.status === "purged"
      ? Promise.resolve(new Map<number, PublicAuthorSummary>())
      : getPublicAuthorsByIds(db, [row.authorAccountId]),
    row.status === "active"
      ? listAppendsByTargets(db, "reply", [row.id])
      : Promise.resolve(new Map<number, PublicAppendItem[]>()),
  ]);
  return toPublicReplyItem(row, authorMap, appendsMap);
}

export interface AuthorPublicReplySummary {
  publicId: string;
  floor: number;
  excerpt: string;
  createdAt: string;
  topic: {
    publicId: string;
    title: string;
    nodeName: string;
    nodeSlug: string;
  };
}

/**
 * 查询某用户最近公开发表的未隐藏、未撤回回复（仅包含活跃帖子，严格禁止泄露隐藏或私密内容）。
 */
export async function listPublicRepliesByAuthor(
  db: Database,
  accountId: number,
  limit = 20
): Promise<AuthorPublicReplySummary[]> {
  if (!Number.isInteger(accountId) || accountId <= 0) {
    return [];
  }
  const safeLimit = Math.min(50, Math.max(1, limit));

  const rows = await db
    .select({
      replyPublicId: replies.publicId,
      floor: replies.floor,
      bodyMarkdown: replies.bodyMarkdown,
      createdAt: replies.createdAt,
      topicPublicId: topics.publicId,
      topicTitle: topics.title,
      nodeId: topics.nodeId,
    })
    .from(replies)
    .innerJoin(topics, eq(replies.topicId, topics.id))
    .where(
      and(
        eq(replies.authorAccountId, accountId),
        eq(replies.status, "active"),
        eq(topics.status, "active")
      )
    )
    .orderBy(desc(replies.createdAt), desc(replies.id))
    .limit(safeLimit);

  if (rows.length === 0) {
    return [];
  }

  const nodeIds = Array.from(new Set(rows.map((r) => r.nodeId)));
  const nodeList = await listNodesByIds(db, nodeIds);
  const nodeMap = new Map(nodeList.map((n) => [n.id, n]));

  return rows.map((r) => {
    const plain = r.bodyMarkdown.replace(/[#>*`[\]()!]/g, " ").replace(/\s+/g, " ").trim();
    const excerpt = plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
    const node = nodeMap.get(r.nodeId);
    return {
      publicId: r.replyPublicId,
      floor: r.floor,
      excerpt,
      createdAt: r.createdAt.toISOString(),
      topic: {
        publicId: r.topicPublicId,
        title: r.topicTitle,
        nodeName: node?.name ?? "社区",
        nodeSlug: node?.slug ?? "",
      },
    };
  });
}
