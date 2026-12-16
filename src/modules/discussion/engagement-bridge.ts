import { and, eq, inArray, sql } from "drizzle-orm";
import { listNodesByIds } from "@/modules/taxonomy";
import type { Database } from "@/shared/db";
import { replies, topics } from "./schema";

export interface UpvoteTargetMeta {
  internalId: number;
  authorAccountId: number;
  status: string;
  upvoteCount: number;
  topicPublicId: string;
  nodeSlug?: string;
  tabSlug?: string;
  floor: number | null;
  titleExcerpt: string;
}

/**
 * 供 Engagement 模块受控读取 Topic / Reply 的赞同元数据，禁止跨模块直查内部表。
 */
export async function getUpvoteTargetMeta(
  db: Pick<Database, "select">,
  targetType: "topic" | "reply",
  publicId: string
): Promise<UpvoteTargetMeta | null> {
  if (targetType === "topic") {
    const rows = await db
      .select({
        internalId: topics.id,
        authorAccountId: topics.authorAccountId,
        status: topics.status,
        upvoteCount: topics.upvoteCount,
        topicPublicId: topics.publicId,
        nodeId: topics.nodeId,
        titleExcerpt: topics.title,
      })
      .from(topics)
      .where(and(eq(topics.publicId, publicId), eq(topics.status, "active")))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const nodes = await listNodesByIds(db as Database, [row.nodeId]).catch(() => []);
    return {
      internalId: row.internalId,
      authorAccountId: row.authorAccountId,
      status: row.status,
      upvoteCount: row.upvoteCount,
      topicPublicId: row.topicPublicId,
      nodeSlug: nodes[0]?.slug,
      tabSlug: nodes[0]?.tabSlug,
      floor: null,
      titleExcerpt: row.titleExcerpt,
    };
  }

  const rows = await db
    .select({
      internalId: replies.id,
      authorAccountId: replies.authorAccountId,
      status: replies.status,
      upvoteCount: replies.upvoteCount,
      topicPublicId: topics.publicId,
      nodeId: topics.nodeId,
      floor: replies.floor,
      titleExcerpt: topics.title,
    })
    .from(replies)
    .innerJoin(topics, eq(replies.topicId, topics.id))
    .where(and(eq(replies.publicId, publicId), eq(replies.status, "active")))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const nodes = await listNodesByIds(db as Database, [row.nodeId]).catch(() => []);
  return {
    internalId: row.internalId,
    authorAccountId: row.authorAccountId,
    status: row.status,
    upvoteCount: row.upvoteCount,
    topicPublicId: row.topicPublicId,
    nodeSlug: nodes[0]?.slug,
    tabSlug: nodes[0]?.tabSlug,
    floor: row.floor,
    titleExcerpt: row.titleExcerpt,
  };
}

/**
 * 在共享事务内原子更新 Topic / Reply 赞同计数器，保持非负。
 */
export async function adjustTargetUpvoteCount(
  db: Pick<Database, "update">,
  targetType: "topic" | "reply",
  internalId: number,
  delta: number
): Promise<number> {
  if (targetType === "topic") {
    const rows = await db
      .update(topics)
      .set({
        upvoteCount: sql`GREATEST(0, ${topics.upvoteCount} + ${delta})`,
      })
      .where(eq(topics.id, internalId))
      .returning({ upvoteCount: topics.upvoteCount });
    return rows[0]?.upvoteCount ?? 0;
  }

  const rows = await db
    .update(replies)
    .set({
      upvoteCount: sql`GREATEST(0, ${replies.upvoteCount} + ${delta})`,
    })
    .where(eq(replies.id, internalId))
    .returning({ upvoteCount: replies.upvoteCount });
  return rows[0]?.upvoteCount ?? 0;
}

/**
 * 批量解析公开 ID 与内部主键映射，供浏览态一次性渲染点赞高亮状态。
 */
export async function resolveUpvoteTargetIds(
  db: Pick<Database, "select">,
  input: { topicPublicId?: string; replyPublicIds?: string[] }
): Promise<{
  topicInternalId: number | null;
  replyMap: Map<number, string>;
}> {
  let topicInternalId: number | null = null;
  const replyMap = new Map<number, string>();

  if (input.topicPublicId) {
    const tRows = await db
      .select({ id: topics.id })
      .from(topics)
      .where(and(eq(topics.publicId, input.topicPublicId), eq(topics.status, "active")))
      .limit(1);
    topicInternalId = tRows[0]?.id ?? null;
  }

  const replyIds = input.replyPublicIds?.filter((id) => id.length > 0) ?? [];
  if (replyIds.length > 0) {
    const rRows = await db
      .select({ id: replies.id, publicId: replies.publicId })
      .from(replies)
      .where(and(inArray(replies.publicId, replyIds), eq(replies.status, "active")));
    for (const row of rRows) {
      replyMap.set(row.id, row.publicId);
    }
  }

  return { topicInternalId, replyMap };
}

/**
 * 按公开 ID 解析活跃 Topic 内部主键，供收藏、关注、忽略等受控桥接写入使用。
 */
export async function resolveTopicInternalId(
  db: Pick<Database, "select">,
  publicId: string
): Promise<number | null> {
  const rows = await db
    .select({ id: topics.id })
    .from(topics)
    .where(and(eq(topics.publicId, publicId), eq(topics.status, "active")))
    .limit(1);
  return rows[0]?.id ?? null;
}

export interface AccountContentContribution {
  topicCount: number;
  replyCount: number;
  activeDates: string[];
}

/**
 * 批量统计账号的公开主题/回复贡献数及活跃 UTC 日期，供 TL0–TL7 评估 Worker 使用。
 */
export async function getAccountContentContributionStats(
  db: Pick<Database, "select">,
  accountIds: number[]
): Promise<Map<number, AccountContentContribution>> {
  const uniqueIds = Array.from(
    new Set(accountIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  const result = new Map<number, AccountContentContribution>();
  if (uniqueIds.length === 0) {
    return result;
  }

  const dateMap = new Map<number, Set<string>>();
  const ensure = (accountId: number) => {
    let entry = result.get(accountId);
    if (!entry) {
      entry = { topicCount: 0, replyCount: 0, activeDates: [] };
      result.set(accountId, entry);
      dateMap.set(accountId, new Set<string>());
    }
    return { entry, dates: dateMap.get(accountId)! };
  };

  const [topicRows, replyRows] = await Promise.all([
    db
      .select({
        authorAccountId: topics.authorAccountId,
        createdAt: topics.createdAt,
      })
      .from(topics)
      .where(and(inArray(topics.authorAccountId, uniqueIds), eq(topics.status, "active"))),
    db
      .select({
        authorAccountId: replies.authorAccountId,
        createdAt: replies.createdAt,
      })
      .from(replies)
      .where(and(inArray(replies.authorAccountId, uniqueIds), eq(replies.status, "active"))),
  ]);

  for (const row of topicRows) {
    const { entry, dates } = ensure(row.authorAccountId);
    entry.topicCount += 1;
    dates.add(row.createdAt.toISOString().slice(0, 10));
  }

  for (const row of replyRows) {
    const { entry, dates } = ensure(row.authorAccountId);
    entry.replyCount += 1;
    dates.add(row.createdAt.toISOString().slice(0, 10));
  }

  for (const [accountId, dates] of dateMap.entries()) {
    const entry = result.get(accountId);
    if (entry) {
      entry.activeDates = Array.from(dates);
    }
  }

  return result;
}
