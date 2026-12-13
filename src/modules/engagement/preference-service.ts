import { and, desc, eq, sql } from "drizzle-orm";
import {
  listPublicTopicsByIds,
  resolveTopicInternalId,
  type TopicListItem,
} from "@/modules/discussion";
import type { Database } from "@/shared/db";
import { EngagementError } from "./errors";
import { bookmarks, topicIgnores, watches } from "./schema";

export interface ViewerTopicPreferences {
  bookmarked: boolean;
  watched: boolean;
  ignored: boolean;
}

type TopicRelationTable = typeof bookmarks | typeof watches | typeof topicIgnores;

async function toggleTopicRelation(
  db: Database,
  table: TopicRelationTable,
  lockPrefix: "bookmark" | "watch" | "ignore",
  accountId: number,
  topicPublicId: string
): Promise<boolean> {
  const topicId = await resolveTopicInternalId(db, topicPublicId);
  if (topicId === null) {
    throw new EngagementError("TARGET_NOT_FOUND", 404, "目标主题不存在或当前不可操作");
  }

  return db.transaction(async (tx) => {
    const lockKey = `${lockPrefix}:${accountId}:${topicId}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);

    const existing = await tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.accountId, accountId), eq(table.topicId, topicId)))
      .limit(1);

    if (existing.length > 0) {
      await tx.delete(table).where(eq(table.id, existing[0]!.id));
      return false;
    }

    await tx
      .insert(table)
      .values({ accountId, topicId })
      .onConflictDoNothing({ target: [table.accountId, table.topicId] });
    return true;
  });
}

async function listTopicsFromRelationTable(
  db: Database,
  table: typeof bookmarks | typeof topicIgnores,
  accountId: number,
  limit = 50
): Promise<TopicListItem[]> {
  const rows = await db
    .select({ topicId: table.topicId })
    .from(table)
    .where(eq(table.accountId, accountId))
    .orderBy(desc(table.createdAt), desc(table.id))
    .limit(Math.min(100, Math.max(1, limit)));

  return listPublicTopicsByIds(
    db,
    rows.map((row) => row.topicId)
  );
}

/**
 * 收藏 / 取消收藏 Topic（幂等并发安全切换）。
 */
export async function toggleBookmark(
  db: Database,
  input: { accountId: number; topicPublicId: string }
): Promise<{ bookmarked: boolean }> {
  const bookmarked = await toggleTopicRelation(
    db,
    bookmarks,
    "bookmark",
    input.accountId,
    input.topicPublicId
  );
  return { bookmarked };
}

/**
 * 关注 / 取消关注 Topic（为后续通知分发订阅关系提供状态）。
 */
export async function toggleWatch(
  db: Database,
  input: { accountId: number; topicPublicId: string }
): Promise<{ watched: boolean }> {
  const watched = await toggleTopicRelation(
    db,
    watches,
    "watch",
    input.accountId,
    input.topicPublicId
  );
  return { watched };
}

/**
 * 个人忽略 / 取消忽略单个 Topic（V1 不含 Member 屏蔽，不影响全站或其他人视图）。
 */
export async function toggleIgnoreTopic(
  db: Database,
  input: { accountId: number; topicPublicId: string }
): Promise<{ ignored: boolean }> {
  const ignored = await toggleTopicRelation(
    db,
    topicIgnores,
    "ignore",
    input.accountId,
    input.topicPublicId
  );
  return { ignored };
}

export async function getViewerTopicPreferences(
  db: Database,
  accountId: number,
  topicPublicId: string
): Promise<ViewerTopicPreferences> {
  const topicId = await resolveTopicInternalId(db, topicPublicId);
  if (topicId === null) {
    return { bookmarked: false, watched: false, ignored: false };
  }

  const [bRows, wRows, iRows] = await Promise.all([
    db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(and(eq(bookmarks.accountId, accountId), eq(bookmarks.topicId, topicId)))
      .limit(1),
    db
      .select({ id: watches.id })
      .from(watches)
      .where(and(eq(watches.accountId, accountId), eq(watches.topicId, topicId)))
      .limit(1),
    db
      .select({ id: topicIgnores.id })
      .from(topicIgnores)
      .where(and(eq(topicIgnores.accountId, accountId), eq(topicIgnores.topicId, topicId)))
      .limit(1),
  ]);

  return {
    bookmarked: bRows.length > 0,
    watched: wRows.length > 0,
    ignored: iRows.length > 0,
  };
}

export async function listIgnoredTopicIds(
  db: Pick<Database, "select">,
  accountId: number
): Promise<number[]> {
  const rows = await db
    .select({ topicId: topicIgnores.topicId })
    .from(topicIgnores)
    .where(eq(topicIgnores.accountId, accountId));
  return rows.map((row) => row.topicId);
}

export async function listBookmarkedTopics(
  db: Database,
  accountId: number,
  limit = 50
): Promise<TopicListItem[]> {
  return listTopicsFromRelationTable(db, bookmarks, accountId, limit);
}

export async function listIgnoredTopics(
  db: Database,
  accountId: number,
  limit = 50
): Promise<TopicListItem[]> {
  return listTopicsFromRelationTable(db, topicIgnores, accountId, limit);
}

/**
 * 供 Notification 模块查询订阅指定 Topic 的所有账户 ID。
 */
export async function listTopicWatcherAccountIds(
  db: Pick<Database, "select">,
  topicId: number
): Promise<number[]> {
  const rows = await db
    .select({ accountId: watches.accountId })
    .from(watches)
    .where(eq(watches.topicId, topicId));
  return rows.map((row) => row.accountId);
}
