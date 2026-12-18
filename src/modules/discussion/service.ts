import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, not, notInArray, or, sql, type SQL } from "drizzle-orm";
import type Redis from "ioredis";
import {
  assertAccountNotMuted,
  getPublicAuthorsByIds,
  IdentityError,
  type PublicAuthorSummary,
} from "@/modules/identity";
import { markMediaAssetsReferenced } from "@/modules/media";
import {
  assertMerchantTradeAccess,
  getMerchantByPublicIdOrSlug,
  listPublicMerchantsByIds,
  MerchantError,
  type PublicMerchantBadgeSummary,
} from "@/modules/merchant";
import {
  getNodeBySlug,
  listActiveNodes,
  listNodesByIds,
  type PublicNode,
} from "@/modules/taxonomy";
import { systemClock, type Clock } from "@/shared/clock";
import type { AntiFloodPolicyConfig } from "@/shared/config/anti-flood";
import { getValidatedV1Defaults } from "@/shared/config/v1-defaults";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  publicGlobalChannel,
  publicNodeChannel,
  publicPinsChannel,
  publicTabChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { consumeRateLimit } from "@/shared/security";
import { DiscussionError } from "./errors";
import { listAppendsByTargets, type PublicAppendItem } from "./lifecycle-service";
import { enhanceDiscussionRefsHtml, renderSafeMarkdown } from "./markdown";
import { topics, tradeDetails, tradeStatusHistory } from "./schema";
import { syncTopicSearchIndex } from "./search-sync";
import {
  getTradeDetailForTopic,
  getTradeSummaryMapByTopicIds,
  type PublicTradeDetail,
  type PublicTradeSummary,
} from "./trade-service";
import {
  normalizeTradeInput,
  type CreateTradeInput,
  type TradeKind,
  type TradeStatus,
} from "./trade-state-machine";

export type TopicSortMode = "active" | "latest" | "hot";

export interface DiscussionDeps {
  db: Database;
  redis: Redis;
  clock?: Clock;
  appUrl?: string;
  mediaPublicBaseUrl?: string;
  tl0TopicLimitPerWindow?: number;
  tl0TopicWindowSeconds?: number;
  tl0AllowExternalLinks?: boolean;
  merchantNewAgeHours?: number;
  merchantNewTopicLimitPerWindow?: number;
  merchantTopicLimitPerWindow?: number;
  merchantTopicWindowSeconds?: number;
  merchantOperatorTopicLimitPerWindow?: number;
  replySelfBumpCooldownMinutes?: number;
  replyPageSize?: number;
  antiFloodPolicy?: Partial<AntiFloodPolicyConfig>;
}

export type PinScope = "global" | "node";

export interface TopicListItem {
  publicId: string;
  title: string;
  topicType: string;
  authorPartyType: "member" | "merchant";
  merchant: PublicMerchantBadgeSummary | null;
  status: string;
  replyCount: number;
  upvoteCount: number;
  isLocked: boolean;
  isPinned: boolean;
  pinScope: PinScope;
  pinPriority: number;
  pinExpiresAt: string | null;
  isSunk: boolean;
  lastActiveAt: string;
  createdAt: string;
  node: {
    slug: string;
    name: string;
    tabSlug: string;
    tabName: string;
    isTradeEnabled: boolean;
  };
  author: PublicAuthorSummary;
  trade: PublicTradeSummary | null;
}

export interface TopicDetail extends TopicListItem {
  bodyMarkdown: string;
  bodyHtml: string;
  editedAt: string | null;
  withdrawnAt: string | null;
  appends: PublicAppendItem[];
  trade: PublicTradeDetail | null;
}

export interface CreateTopicInput {
  authorAccountId: number;
  authorTrustLevel: number;
  nodeSlug: string;
  title: string;
  bodyMarkdown: string;
  mediaAssetPublicIds?: string[];
  trade?: CreateTradeInput;
  partyType?: "member" | "merchant";
  merchantPublicId?: string;
}

function buildOrderBy(sort: TopicSortMode, omitPinnedSort = false) {
  if (sort === "latest") {
    return omitPinnedSort
      ? [desc(topics.createdAt), desc(topics.id)]
      : [desc(topics.isPinned), desc(topics.createdAt), desc(topics.id)];
  }
  if (sort === "hot") {
    const liveFormula = sql`((${topics.replyCount} * 2.0 + ${topics.upvoteCount} * 3.0 + 1.0) / POWER(GREATEST(EXTRACT(EPOCH FROM (NOW() - ${topics.createdAt})) / 3600.0, 0.0) + 2.0, 1.5))`;
    const effectiveHot = sql`CASE WHEN ${topics.hotScore} > 0 THEN ${topics.hotScore} ELSE ${liveFormula} END`;
    return omitPinnedSort
      ? [desc(effectiveHot), desc(topics.createdAt), desc(topics.id)]
      : [desc(topics.isPinned), desc(effectiveHot), desc(topics.createdAt), desc(topics.id)];
  }
  return omitPinnedSort
    ? [desc(topics.lastActiveAt), desc(topics.id)]
    : [desc(topics.isPinned), desc(topics.lastActiveAt), desc(topics.id)];
}

function toTopicListItem(
  row: typeof topics.$inferSelect,
  nodeMap: Map<number, PublicNode>,
  authorMap: Map<number, PublicAuthorSummary>,
  tradeMap?: Map<number, PublicTradeSummary>,
  merchantMap?: Map<number, PublicMerchantBadgeSummary>
): TopicListItem {
  const node = nodeMap.get(row.nodeId);
  const author = authorMap.get(row.authorAccountId) ?? {
    accountId: row.authorAccountId,
    publicId: "unknown00000",
    username: null,
    displayName: "已注销用户",
    trustLevel: 0,
    deleted: true,
    banned: false,
  };

  return {
    publicId: row.publicId,
    title: row.title,
    topicType: row.topicType,
    authorPartyType: row.authorPartyType === "merchant" ? "merchant" : "member",
    merchant: row.merchantId ? (merchantMap?.get(row.merchantId) ?? null) : null,
    status: row.status,
    replyCount: row.replyCount,
    upvoteCount: row.upvoteCount,
    isLocked: row.isLocked,
    isPinned: row.isPinned,
    pinScope: row.pinScope === "global" ? "global" : "node",
    pinPriority: row.pinPriority ?? 0,
    pinExpiresAt: row.pinExpiresAt ? row.pinExpiresAt.toISOString() : null,
    isSunk: row.isSunk,
    lastActiveAt: row.lastActiveAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    node: node
      ? {
          slug: node.slug,
          name: node.name,
          tabSlug: node.tabSlug,
          tabName: node.tabName,
          isTradeEnabled: node.isTradeEnabled,
        }
      : {
          slug: "unknown",
          name: "未知版块",
          tabSlug: "unknown",
          tabName: "未知分类",
          isTradeEnabled: false,
        },
    author,
    trade: tradeMap?.get(row.id) ?? null,
  };
}

export async function createTopic(
  deps: DiscussionDeps,
  input: CreateTopicInput
): Promise<TopicDetail> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const title = input.title.trim();
  const bodyMarkdown = input.bodyMarkdown.trim();

  if (title.length < 3 || title.length > 160) {
    throw new DiscussionError("INVALID_TITLE", 400, "Topic 标题长度需在 3 到 160 个字符之间");
  }
  if (bodyMarkdown.length < 1 || bodyMarkdown.length > 50_000) {
    throw new DiscussionError("INVALID_BODY", 400, "正文内容不能为空且不得超过 50,000 字符");
  }

  const node = await getNodeBySlug(deps.db, input.nodeSlug);
  if (!node) {
    throw new DiscussionError("NODE_NOT_FOUND", 404, "目标 Node 不存在或尚未启用");
  }

  try {
    await assertAccountNotMuted(deps.db, input.authorAccountId, now);
  } catch (err) {
    if (err instanceof IdentityError) {
      throw new DiscussionError(err.code, err.status, err.message);
    }
    throw err;
  }

  // 双轨发帖准入与反滥用分流（V2-T11）
  const partyType: "member" | "merchant" =
    input.partyType === "merchant" ? "merchant" : "member";
  let resolvedMerchant: Awaited<ReturnType<typeof getMerchantByPublicIdOrSlug>> | null = null;

  if (partyType === "merchant") {
    if (!input.merchantPublicId?.trim()) {
      throw new DiscussionError("MERCHANT_PUBLIC_ID_REQUIRED", 400, "代表商家发帖须提供商家 Public ID");
    }
    try {
      resolvedMerchant = await getMerchantByPublicIdOrSlug(deps.db, input.merchantPublicId);
      if (resolvedMerchant.operatingStatus !== "verified") {
        throw new DiscussionError(
          "MERCHANT_NOT_VERIFIED",
          409,
          "仅处于已核验有效态（Verified）的商家允许通过商家双轨发帖通道发布内容"
        );
      }
      await assertMerchantTradeAccess(deps.db, resolvedMerchant.id, input.authorAccountId);
    } catch (err) {
      if (err instanceof MerchantError) {
        throw new DiscussionError(err.code, err.status, err.message);
      }
      throw err;
    }
  }

  let normalizedTrade: ReturnType<typeof normalizeTradeInput> | null = null;
  if (input.trade) {
    if (!node.isTradeEnabled) {
      throw new DiscussionError(
        "NODE_NOT_TRADE_ENABLED",
        400,
        "当前 Node 未启用交易功能，无法发布 Trade Topic"
      );
    }
    if (partyType === "member" && input.authorTrustLevel < 3) {
      throw new DiscussionError(
        "TRADE_TL3_REQUIRED",
        403,
        "以个人身份发布 Trade Topic 需要 TL3 及以上信任等级，或改用已核验（Verified）商家身份发布"
      );
    }
    normalizedTrade = normalizeTradeInput(
      input.trade,
      getValidatedV1Defaults().tradeSupportedCurrencies
    );
  }

  const rendered = renderSafeMarkdown(bodyMarkdown, {
    appOrigin: deps.appUrl,
    mediaOrigin: deps.mediaPublicBaseUrl,
  });
  const enhancedHtml = await enhanceDiscussionRefsHtml(rendered.html, deps.db);

  if (partyType === "merchant" && resolvedMerchant) {
    // 商家独立反滥用：商家级（新认证商家前 N 小时更严） + 操作人级双重限流，绝不修改账户 TL 或套用个人 TL0 规则
    const env = getEnv();
    const newAgeMs =
      (deps.merchantNewAgeHours ?? env.MERCHANT_NEW_AGE_HOURS) * 3600 * 1000;
    const isNewMerchant =
      now.getTime() - (resolvedMerchant.verifiedAt ?? resolvedMerchant.createdAt).getTime() <
      newAgeMs;
    const merchantLimit = isNewMerchant
      ? (deps.merchantNewTopicLimitPerWindow ?? env.MERCHANT_NEW_TOPIC_LIMIT_PER_WINDOW)
      : (deps.merchantTopicLimitPerWindow ?? env.MERCHANT_TOPIC_LIMIT_PER_WINDOW);
    const windowSeconds = deps.merchantTopicWindowSeconds ?? env.MERCHANT_TOPIC_WINDOW_SECONDS;
    const operatorLimit =
      deps.merchantOperatorTopicLimitPerWindow ?? env.MERCHANT_OPERATOR_TOPIC_LIMIT_PER_WINDOW;

    const [merchRl, opRl] = await Promise.all([
      consumeRateLimit(deps.redis, `discussion:merchant:topic:${resolvedMerchant.id}`, {
        limit: merchantLimit,
        windowSeconds,
      }),
      consumeRateLimit(deps.redis, `discussion:merchant_op:topic:${input.authorAccountId}`, {
        limit: operatorLimit,
        windowSeconds,
      }),
    ]);
    if (!merchRl.allowed || !opRl.allowed) {
      throw new DiscussionError(
        "MERCHANT_POST_RATE_LIMITED",
        429,
        "商家或当前操作成员在当前时段的发帖频次已达上限，请稍后再试"
      );
    }
  } else if (input.authorTrustLevel <= 0) {
    const allowExternal = deps.tl0AllowExternalLinks ?? false;
    if (!allowExternal && rendered.externalLinkCount > 0) {
      throw new DiscussionError(
        "TL0_EXTERNAL_LINK_RESTRICTED",
        403,
        "TL0 新手成员暂不允许发布外部链接，请移除第三方外链或提升信任等级后重试"
      );
    }

    const limit = deps.tl0TopicLimitPerWindow ?? 5;
    const windowSeconds = deps.tl0TopicWindowSeconds ?? 3600;
    const rl = await consumeRateLimit(
      deps.redis,
      `discussion:tl0:topic:${input.authorAccountId}`,
      { limit, windowSeconds }
    );
    if (!rl.allowed) {
      throw new DiscussionError(
        "TL0_POST_RATE_LIMITED",
        429,
        "TL0 新手发帖频次已达当前时段上限，请稍后再试"
      );
    }
  }

  const inserted = await withPublicIdCollisionRetry(async (publicId) => {
    return deps.db.transaction(async (tx) => {
      const rows = await tx
        .insert(topics)
        .values({
          publicId,
          nodeId: node.id,
          authorAccountId: input.authorAccountId,
          authorPartyType: partyType,
          merchantId: resolvedMerchant?.id ?? null,
          title,
          bodyMarkdown,
          bodyHtml: enhancedHtml,
          topicType: normalizedTrade ? "trade" : "discussion",
          status: "active",
          isLocked: false,
          lastActiveAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const topicRow = rows[0]!;
      if (normalizedTrade) {
        await tx.insert(tradeDetails).values({
          topicId: topicRow.id,
          tradeKind: normalizedTrade.tradeKind,
          tradeStatus: "Active",
          priceAmount: normalizedTrade.priceAmount,
          currency: normalizedTrade.currency,
          isNegotiable: normalizedTrade.isNegotiable,
          contactInfo: normalizedTrade.contactInfo,
          contactVisibility: normalizedTrade.contactVisibility,
          createdAt: now,
          updatedAt: now,
        });

        await tx.insert(tradeStatusHistory).values({
          topicId: topicRow.id,
          actorAccountId: input.authorAccountId,
          actorRole: "author",
          fromStatus: null,
          toStatus: "Active",
          reason: "CREATED",
          createdAt: now,
        });
      }

      return topicRow;
    });
  });

  if (input.mediaAssetPublicIds && input.mediaAssetPublicIds.length > 0) {
    await markMediaAssetsReferenced(deps.db, {
      assetPublicIds: input.mediaAssetPublicIds,
      uploaderAccountId: input.authorAccountId,
      targetType: "topic",
      targetId: inserted.id,
    });
  }

  await syncTopicSearchIndex(deps.db, inserted.id);

  const [authorMap, tradeDetail, merchantMap] = await Promise.all([
    getPublicAuthorsByIds(deps.db, [input.authorAccountId]),
    normalizedTrade
      ? getTradeDetailForTopic(deps.db, inserted.id, { trustLevel: input.authorTrustLevel })
      : Promise.resolve(null),
    inserted.merchantId
      ? listPublicMerchantsByIds(deps.db, [inserted.merchantId])
      : Promise.resolve(new Map<number, PublicMerchantBadgeSummary>()),
  ]);
  const nodeMap = new Map([[node.id, node]]);
  const item = toTopicListItem(inserted, nodeMap, authorMap, undefined, merchantMap);

  await publishRealtimeEvent(
    [publicGlobalChannel(), publicNodeChannel(node.slug), publicTabChannel(node.tabSlug)],
    "topic.created",
    "community",
    {
      topicPublicId: item.publicId,
      title: item.title,
      topicType: item.topicType,
      nodeSlug: item.node.slug,
      tabSlug: item.node.tabSlug,
      authorUsername: item.author.username,
      createdAt: item.createdAt,
    },
    deps.redis
  );

  return {
    ...item,
    bodyMarkdown: inserted.bodyMarkdown,
    bodyHtml: inserted.bodyHtml,
    editedAt: inserted.editedAt ? inserted.editedAt.toISOString() : null,
    withdrawnAt: inserted.withdrawnAt ? inserted.withdrawnAt.toISOString() : null,
    appends: [],
    trade: tradeDetail,
  };
}

export async function listPinnedTopics(
  db: Database,
  options: {
    tabSlug?: string;
    nodeSlug?: string;
    excludeTopicIds?: number[];
    includeAllForAdmin?: boolean;
    now?: Date;
  } = {}
): Promise<TopicListItem[]> {
  const now = options.now ?? systemClock.now();
  const conditions: SQL[] = [
    eq(topics.status, "active"),
    eq(topics.isPinned, true),
    or(isNull(topics.pinExpiresAt), gt(topics.pinExpiresAt, now))!,
  ];

  if (options.excludeTopicIds && options.excludeTopicIds.length > 0) {
    conditions.push(notInArray(topics.id, options.excludeTopicIds));
  }

  if (!options.includeAllForAdmin) {
    if (options.nodeSlug) {
      const node = await getNodeBySlug(db, options.nodeSlug);
      if (!node) return [];
      conditions.push(
        or(
          eq(topics.pinScope, "global"),
          and(eq(topics.pinScope, "node"), eq(topics.nodeId, node.id))
        )!
      );
    } else if (options.tabSlug) {
      const tabNodes = await listActiveNodes(db, { tabSlug: options.tabSlug });
      if (tabNodes.length > 0) {
        conditions.push(
          or(
            eq(topics.pinScope, "global"),
            and(
              eq(topics.pinScope, "node"),
              inArray(
                topics.nodeId,
                tabNodes.map((n) => n.id)
              )
            )
          )!
        );
      } else {
        conditions.push(eq(topics.pinScope, "global"));
      }
    } else {
      conditions.push(eq(topics.pinScope, "global"));
    }
  }

  const rows = await db
    .select()
    .from(topics)
    .where(and(...conditions))
    .orderBy(
      sql`CASE WHEN ${topics.pinScope} = 'global' THEN 0 ELSE 1 END ASC`,
      desc(topics.pinPriority),
      desc(topics.updatedAt),
      desc(topics.id)
    )
    .limit(50);

  if (rows.length === 0) return [];

  const tradeIds = rows.filter((r) => r.topicType === "trade").map((r) => r.id);
  const merchantIds = rows
    .map((r) => r.merchantId)
    .filter((id): id is number => typeof id === "number" && id > 0);

  const [nodesList, authorMap, tradeMap, merchantMap] = await Promise.all([
    listNodesByIds(
      db,
      rows.map((r) => r.nodeId)
    ),
    getPublicAuthorsByIds(
      db,
      rows.map((r) => r.authorAccountId)
    ),
    tradeIds.length > 0
      ? getTradeSummaryMapByTopicIds(db, tradeIds)
      : Promise.resolve(new Map<number, PublicTradeSummary>()),
    listPublicMerchantsByIds(db, merchantIds),
  ]);
  const nodeMap = new Map(nodesList.map((n) => [n.id, n]));
  return rows.map((row) => toTopicListItem(row, nodeMap, authorMap, tradeMap, merchantMap));
}

export async function expireStalePinnedTopics(
  db: Database,
  options: { now?: Date } = {}
): Promise<{ expiredCount: number; expiredTopics: Array<{ publicId: string; nodeId: number }> }> {
  const now = options.now ?? systemClock.now();
  const updated = await db
    .update(topics)
    .set({
      isPinned: false,
      pinScope: "node",
      pinPriority: 0,
      pinExpiresAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(topics.isPinned, true),
        isNotNull(topics.pinExpiresAt),
        lte(topics.pinExpiresAt, now)
      )
    )
    .returning({
      publicId: topics.publicId,
      nodeId: topics.nodeId,
    });

  if (updated.length > 0) {
    const nodeRows = await listNodesByIds(
      db,
      Array.from(new Set(updated.map((u) => u.nodeId)))
    ).catch(() => []);
    const channels = new Set<string>([publicPinsChannel(), publicGlobalChannel()]);
    for (const n of nodeRows) {
      channels.add(publicNodeChannel(n.slug));
      channels.add(publicTabChannel(n.tabSlug));
    }
    await publishRealtimeEvent(Array.from(channels), "topic.pin_changed", "community", {
      action: "expired",
      topicPublicIds: updated.map((u) => u.publicId),
    });
  }

  return {
    expiredCount: updated.length,
    expiredTopics: updated,
  };
}

export async function listTopics(
  db: Database,
  options: {
    sort?: TopicSortMode;
    tabSlug?: string;
    nodeSlug?: string;
    authorAccountId?: number;
    merchantPublicIdOrSlug?: string;
    tradeKind?: TradeKind;
    tradeStatus?: TradeStatus;
    excludeTopicIds?: number[];
    excludePinned?: boolean;
    page?: number;
    pageSize?: number;
  } = {}
): Promise<{
  items: TopicListItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}> {
  const sort = options.sort ?? "active";
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 25));
  const now = systemClock.now();

  const conditions: SQL[] = [eq(topics.status, "active")];
  if (typeof options.authorAccountId === "number" && options.authorAccountId > 0) {
    conditions.push(eq(topics.authorAccountId, options.authorAccountId));
  }
  if (options.merchantPublicIdOrSlug) {
    try {
      const m = await getMerchantByPublicIdOrSlug(db, options.merchantPublicIdOrSlug);
      conditions.push(eq(topics.authorPartyType, "merchant"), eq(topics.merchantId, m.id));
    } catch {
      return { items: [], page, pageSize, hasMore: false };
    }
  }
  if (options.excludeTopicIds && options.excludeTopicIds.length > 0) {
    conditions.push(notInArray(topics.id, options.excludeTopicIds));
  }

  if (options.tradeKind || options.tradeStatus) {
    const tradeFilters = [];
    if (options.tradeKind) {
      tradeFilters.push(eq(tradeDetails.tradeKind, options.tradeKind));
    }
    if (options.tradeStatus) {
      tradeFilters.push(eq(tradeDetails.tradeStatus, options.tradeStatus));
    }
    conditions.push(eq(topics.topicType, "trade"));
    conditions.push(
      inArray(
        topics.id,
        db
          .select({ topicId: tradeDetails.topicId })
          .from(tradeDetails)
          .where(and(...tradeFilters))
      )
    );
  }

  let resolvedNodeId: number | null = null;
  let resolvedTabNodeIds: number[] | null = null;
  if (options.nodeSlug) {
    const node = await getNodeBySlug(db, options.nodeSlug);
    if (!node) {
      return { items: [], page, pageSize, hasMore: false };
    }
    resolvedNodeId = node.id;
    conditions.push(eq(topics.nodeId, node.id));
  } else if (options.tabSlug) {
    const tabNodes = await listActiveNodes(db, { tabSlug: options.tabSlug });
    if (tabNodes.length === 0) {
      return { items: [], page, pageSize, hasMore: false };
    }
    resolvedTabNodeIds = tabNodes.map((n) => n.id);
    conditions.push(inArray(topics.nodeId, resolvedTabNodeIds));
  }

  if (options.excludePinned) {
    const activePinBase = and(
      eq(topics.isPinned, true),
      or(isNull(topics.pinExpiresAt), gt(topics.pinExpiresAt, now))!
    )!;
    const scopedPinExpr = resolvedNodeId
      ? and(
          activePinBase,
          or(
            eq(topics.pinScope, "global"),
            and(eq(topics.pinScope, "node"), eq(topics.nodeId, resolvedNodeId))
          )!
        )!
      : resolvedTabNodeIds
        ? and(
            activePinBase,
            or(
              eq(topics.pinScope, "global"),
              and(eq(topics.pinScope, "node"), inArray(topics.nodeId, resolvedTabNodeIds))
            )!
          )!
        : and(activePinBase, eq(topics.pinScope, "global"))!;

    conditions.push(not(scopedPinExpr));
  }

  const rows = await db
    .select()
    .from(topics)
    .where(and(...conditions))
    .orderBy(...buildOrderBy(sort, Boolean(options.excludePinned)))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize);

  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

  if (pageRows.length === 0) {
    return { items: [], page, pageSize, hasMore: false };
  }

  const tradeIds = pageRows.filter((r) => r.topicType === "trade").map((r) => r.id);
  const merchantIds = pageRows
    .map((r) => r.merchantId)
    .filter((id): id is number => typeof id === "number" && id > 0);

  // 受控批量查询：仅 2–4 次 IN 查询即可组装全页 Node、作者、商家与交易摘要，严格消除 N+1
  const [nodesList, authorMap, tradeMap, merchantMap] = await Promise.all([
    listNodesByIds(
      db,
      pageRows.map((r) => r.nodeId)
    ),
    getPublicAuthorsByIds(
      db,
      pageRows.map((r) => r.authorAccountId)
    ),
    tradeIds.length > 0
      ? getTradeSummaryMapByTopicIds(db, tradeIds)
      : Promise.resolve(new Map<number, PublicTradeSummary>()),
    listPublicMerchantsByIds(db, merchantIds),
  ]);
  const nodeMap = new Map(nodesList.map((n) => [n.id, n]));

  return {
    items: pageRows.map((row) =>
      toTopicListItem(row, nodeMap, authorMap, tradeMap, merchantMap)
    ),
    page,
    pageSize,
    hasMore,
  };
}

/**
 * 批量按内部主键读取公开 Topic 列表，保持输入 ID 顺序且严控查询次数（零 N+1）。
 */
export async function listPublicTopicsByIds(
  db: Database,
  topicIds: number[]
): Promise<TopicListItem[]> {
  const uniqueIds = Array.from(new Set(topicIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) {
    return [];
  }

  const rows = await db
    .select()
    .from(topics)
    .where(and(inArray(topics.id, uniqueIds), eq(topics.status, "active")));

  if (rows.length === 0) {
    return [];
  }

  const tradeIds = rows.filter((r) => r.topicType === "trade").map((r) => r.id);
  const merchantIds = rows
    .map((r) => r.merchantId)
    .filter((id): id is number => typeof id === "number" && id > 0);
  const [nodesList, authorMap, tradeMap, merchantMap] = await Promise.all([
    listNodesByIds(
      db,
      rows.map((r) => r.nodeId)
    ),
    getPublicAuthorsByIds(
      db,
      rows.map((r) => r.authorAccountId)
    ),
    tradeIds.length > 0
      ? getTradeSummaryMapByTopicIds(db, tradeIds)
      : Promise.resolve(new Map<number, PublicTradeSummary>()),
    listPublicMerchantsByIds(db, merchantIds),
  ]);
  const nodeMap = new Map(nodesList.map((n) => [n.id, n]));
  const rowMap = new Map(rows.map((r) => [r.id, r]));

  const ordered: TopicListItem[] = [];
  for (const id of uniqueIds) {
    const row = rowMap.get(id);
    if (row) {
      ordered.push(toTopicListItem(row, nodeMap, authorMap, tradeMap, merchantMap));
    }
  }
  return ordered;
}

export async function getPublicTopicByPublicId(
  db: Database,
  publicId: string,
  viewer: { accountId?: number; role?: string; trustLevel: number } | null = null
): Promise<TopicDetail | null> {
  const rows = await db
    .select()
    .from(topics)
    .where(
      and(
        eq(topics.publicId, publicId),
        inArray(topics.status, ["active", "withdrawn", "hidden"])
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  if (row.status === "hidden") {
    const canViewHidden = Boolean(
      viewer &&
        (viewer.accountId === row.authorAccountId ||
          viewer.role === "admin" ||
          viewer.role === "moderator")
    );
    if (!canViewHidden) {
      return null;
    }
  }

  const [nodesList, authorMap, appendsMap, tradeDetail, merchantMap] = await Promise.all([
    listNodesByIds(db, [row.nodeId]),
    getPublicAuthorsByIds(db, [row.authorAccountId]),
    row.status === "active"
      ? listAppendsByTargets(db, "topic", [row.id])
      : Promise.resolve(new Map<number, PublicAppendItem[]>()),
    row.status === "active" && row.topicType === "trade"
      ? getTradeDetailForTopic(db, row.id, viewer)
      : Promise.resolve(null),
    row.merchantId ? listPublicMerchantsByIds(db, [row.merchantId]) : Promise.resolve(new Map()),
  ]);
  const nodeMap = new Map(nodesList.map((n) => [n.id, n]));
  const baseItem = toTopicListItem(row, nodeMap, authorMap, undefined, merchantMap);

  if (row.status === "withdrawn") {
    return {
      ...baseItem,
      title: "[该主题已被作者撤回]",
      bodyMarkdown: "",
      bodyHtml: '<p class="hp-withdrawn">该 Topic 已在撤回窗口内被作者撤回，原文不再展示。</p>',
      editedAt: row.editedAt ? row.editedAt.toISOString() : null,
      withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
      appends: [],
      trade: null,
    };
  }

  if (row.status === "hidden") {
    return {
      ...baseItem,
      bodyMarkdown: "",
      bodyHtml:
        '<p class="hp-hidden">该 Topic 因违规已被管理员隐藏，普通访客访问返回 404。</p>',
      editedAt: row.editedAt ? row.editedAt.toISOString() : null,
      withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
      appends: [],
      trade: null,
    };
  }

  return {
    ...baseItem,
    bodyMarkdown: row.bodyMarkdown,
    bodyHtml: row.bodyHtml,
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
    appends: appendsMap.get(row.id) ?? [],
    trade: tradeDetail,
  };
}

export async function listActiveTopicsForSitemap(
  db: Database,
  limit = 500
): Promise<Array<{ publicId: string; updatedAt: Date }>> {
  return db
    .select({
      publicId: topics.publicId,
      updatedAt: topics.updatedAt,
    })
    .from(topics)
    .where(eq(topics.status, "active"))
    .orderBy(desc(topics.lastActiveAt), desc(topics.id))
    .limit(limit);
}
