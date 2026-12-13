import { and, asc, eq } from "drizzle-orm";
import { getPublicAuthorsByIds } from "@/modules/identity";
import {
  removeSearchDocument,
  removeTopicSearchDocuments,
  syncReplySearchDocument,
  syncTopicSearchDocument,
} from "@/modules/search";
import { listNodesByIds } from "@/modules/taxonomy";
import type { Database } from "@/shared/db";
import { appends, replies, topics, tradeDetails } from "./schema";

/**
 * 将活跃 Topic 及其 Append 合并同步到 Search 公开索引；若状态非 active 则整篇剔除。
 */
export async function syncTopicSearchIndex(
  db: Database,
  topicId: number
): Promise<void> {
  const rows = await db
    .select()
    .from(topics)
    .where(eq(topics.id, topicId))
    .limit(1);
  const topic = rows[0];
  if (!topic) return;

  if (topic.status !== "active") {
    await removeTopicSearchDocuments({ db }, topic.publicId);
    return;
  }

  const [nodesList, authorMap, appendRows, tradeRows] = await Promise.all([
    listNodesByIds(db, [topic.nodeId]),
    getPublicAuthorsByIds(db, [topic.authorAccountId]),
    db
      .select({ bodyMarkdown: appends.bodyMarkdown })
      .from(appends)
      .where(and(eq(appends.targetType, "topic"), eq(appends.targetId, topic.id)))
      .orderBy(asc(appends.seq)),
    topic.topicType === "trade"
      ? db
          .select({
            tradeKind: tradeDetails.tradeKind,
            tradeStatus: tradeDetails.tradeStatus,
          })
          .from(tradeDetails)
          .where(eq(tradeDetails.topicId, topic.id))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const node = nodesList[0];
  const author = authorMap.get(topic.authorAccountId);

  // 严禁把 trade_details.contact_info 写入搜索索引
  await syncTopicSearchDocument(
    { db },
    {
      topicPublicId: topic.publicId,
      nodeSlug: node?.slug ?? "unknown",
      authorUsernameLower: author?.username ? author.username.toLowerCase() : null,
      authorDisplayName: author?.displayName ?? "已注销用户",
      topicType: topic.topicType,
      tradeKind: tradeRows[0]?.tradeKind ?? null,
      tradeStatus: tradeRows[0]?.tradeStatus ?? null,
      title: topic.title,
      bodyMarkdown: topic.bodyMarkdown,
      appendMarkdowns: appendRows.map((a) => a.bodyMarkdown),
      createdAt: topic.createdAt,
      updatedAt: topic.updatedAt,
    }
  );
}

/**
 * 将活跃 Reply 及其 Append 同步到 Search 公开索引；若 Reply 或所属 Topic 非 active 则立即剔除。
 */
export async function syncReplySearchIndex(
  db: Database,
  replyId: number
): Promise<void> {
  const rRows = await db
    .select()
    .from(replies)
    .where(eq(replies.id, replyId))
    .limit(1);
  const reply = rRows[0];
  if (!reply) return;

  const tRows = await db
    .select()
    .from(topics)
    .where(eq(topics.id, reply.topicId))
    .limit(1);
  const topic = tRows[0];

  if (!topic || topic.status !== "active" || reply.status !== "active") {
    await removeSearchDocument({ db }, "reply", reply.publicId);
    return;
  }

  const [nodesList, authorMap, appendRows, tradeRows] = await Promise.all([
    listNodesByIds(db, [topic.nodeId]),
    getPublicAuthorsByIds(db, [reply.authorAccountId]),
    db
      .select({ bodyMarkdown: appends.bodyMarkdown })
      .from(appends)
      .where(and(eq(appends.targetType, "reply"), eq(appends.targetId, reply.id)))
      .orderBy(asc(appends.seq)),
    topic.topicType === "trade"
      ? db
          .select({
            tradeKind: tradeDetails.tradeKind,
            tradeStatus: tradeDetails.tradeStatus,
          })
          .from(tradeDetails)
          .where(eq(tradeDetails.topicId, topic.id))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const node = nodesList[0];
  const author = authorMap.get(reply.authorAccountId);

  await syncReplySearchDocument(
    { db },
    {
      replyPublicId: reply.publicId,
      topicPublicId: topic.publicId,
      floor: reply.floor,
      nodeSlug: node?.slug ?? "unknown",
      topicTitle: topic.title,
      authorUsernameLower: author?.username ? author.username.toLowerCase() : null,
      authorDisplayName: author?.displayName ?? "已注销用户",
      topicType: topic.topicType,
      tradeKind: tradeRows[0]?.tradeKind ?? null,
      tradeStatus: tradeRows[0]?.tradeStatus ?? null,
      bodyMarkdown: reply.bodyMarkdown,
      appendMarkdowns: appendRows.map((a) => a.bodyMarkdown),
      createdAt: reply.createdAt,
      updatedAt: reply.updatedAt,
    }
  );
}
