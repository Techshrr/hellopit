import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/shared/db";
import { replies, topics } from "./schema";

export interface UpvoteTargetMeta {
  internalId: number;
  authorAccountId: number;
  status: string;
  upvoteCount: number;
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
      })
      .from(topics)
      .where(and(eq(topics.publicId, publicId), eq(topics.status, "active")))
      .limit(1);
    return rows[0] ?? null;
  }

  const rows = await db
    .select({
      internalId: replies.id,
      authorAccountId: replies.authorAccountId,
      status: replies.status,
      upvoteCount: replies.upvoteCount,
    })
    .from(replies)
    .where(and(eq(replies.publicId, publicId), eq(replies.status, "active")))
    .limit(1);
  return rows[0] ?? null;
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
