import { eq } from "drizzle-orm";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { DiscussionError } from "./errors";
import { computeTopicHotScore } from "./hot-score";
import { replies, topics } from "./schema";

export interface TopicModerationMeta {
  id: number;
  publicId: string;
  nodeId: number;
  authorAccountId: number;
  topicType: string;
  status: string;
  isPinned: boolean;
  isSunk: boolean;
  isLocked: boolean;
}

export interface ReplyModerationMeta {
  id: number;
  publicId: string;
  topicId: number;
  topicPublicId: string;
  nodeId: number;
  floor: number;
  authorAccountId: number;
  status: string;
}

export async function getTopicModerationMeta(
  db: Pick<Database, "select">,
  topicPublicId: string
): Promise<TopicModerationMeta | null> {
  const rows = await db
    .select({
      id: topics.id,
      publicId: topics.publicId,
      nodeId: topics.nodeId,
      authorAccountId: topics.authorAccountId,
      topicType: topics.topicType,
      status: topics.status,
      isPinned: topics.isPinned,
      isSunk: topics.isSunk,
      isLocked: topics.isLocked,
    })
    .from(topics)
    .where(eq(topics.publicId, topicPublicId))
    .limit(1);

  return rows[0] ?? null;
}

export async function getReplyModerationMeta(
  db: Pick<Database, "select">,
  replyPublicId: string
): Promise<ReplyModerationMeta | null> {
  const rows = await db
    .select({
      id: replies.id,
      publicId: replies.publicId,
      topicId: replies.topicId,
      topicPublicId: topics.publicId,
      nodeId: topics.nodeId,
      floor: replies.floor,
      authorAccountId: replies.authorAccountId,
      status: replies.status,
    })
    .from(replies)
    .innerJoin(topics, eq(replies.topicId, topics.id))
    .where(eq(replies.publicId, replyPublicId))
    .limit(1);

  return rows[0] ?? null;
}

/**
 * 供 Moderation 模块受控更新置顶 / 下沉 / 锁定标记：绝不触碰 lastActiveAt，并在变更下沉时即时重算 hotScore。
 */
export async function setTopicModerationFlags(
  db: Database,
  input: {
    topicPublicId: string;
    isPinned?: boolean;
    isSunk?: boolean;
    isLocked?: boolean;
    now?: Date;
  }
): Promise<{
  before: { isPinned: boolean; isSunk: boolean; isLocked: boolean };
  after: { isPinned: boolean; isSunk: boolean; isLocked: boolean };
  nodeId: number;
}> {
  const now = input.now ?? systemClock.now();
  return db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(topics)
      .where(eq(topics.publicId, input.topicPublicId))
      .for("update")
      .limit(1);

    const row = locked[0];
    if (!row || row.status === "purged") {
      throw new DiscussionError("TOPIC_NOT_FOUND", 404, "Topic 不存在");
    }

    const before = {
      isPinned: row.isPinned,
      isSunk: row.isSunk,
      isLocked: row.isLocked,
    };
    const after = {
      isPinned: input.isPinned ?? row.isPinned,
      isSunk: input.isSunk ?? row.isSunk,
      isLocked: input.isLocked ?? row.isLocked,
    };

    const hotScore =
      after.isSunk !== before.isSunk
        ? computeTopicHotScore({
            replyCount: row.replyCount,
            upvoteCount: row.upvoteCount,
            createdAt: row.createdAt,
            now,
            isSunk: after.isSunk,
          })
        : row.hotScore;

    await tx
      .update(topics)
      .set({
        isPinned: after.isPinned,
        isSunk: after.isSunk,
        isLocked: after.isLocked,
        hotScore,
        updatedAt: now,
      })
      .where(eq(topics.id, row.id));

    return { before, after, nodeId: row.nodeId };
  });
}
