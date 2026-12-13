import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { topics } from "./schema";

export interface HotScoreInput {
  replyCount: number;
  upvoteCount: number;
  createdAt: Date;
  now: Date;
  isSunk: boolean;
}

/**
 * 计算主题热门分：结合回复、赞同与时间衰减；已下沉（isSunk）主题强制施加低权重衰减，始终保持严格正数以区分未计算行。
 */
export function computeTopicHotScore(input: HotScoreInput): number {
  const ageHours = Math.max(
    0,
    (input.now.getTime() - input.createdAt.getTime()) / (3600 * 1000)
  );
  const numerator = input.replyCount * 2 + input.upvoteCount * 3 + 1;
  const gravityDenominator = Math.pow(ageHours + 2, 1.5);
  const sinkFactor = input.isSunk ? 0.05 : 1;
  const raw = (numerator / gravityDenominator) * sinkFactor;
  return Math.max(1e-9, Number(raw.toFixed(8)));
}

/**
 * 定时重算所有活跃 Topic 的热门分并持久化，供热帖排序索引复用，幂等支持批量执行。
 */
export async function recalculateActiveTopicHotScores(
  db: Database,
  options: { now?: Date; batchSize?: number } = {}
): Promise<{ processedCount: number; updatedCount: number }> {
  const now = options.now ?? systemClock.now();
  const batchSize = Math.min(500, Math.max(10, options.batchSize ?? 200));

  let afterId = 0;
  let processedCount = 0;
  let updatedCount = 0;

  while (true) {
    const rows = await db
      .select({
        id: topics.id,
        replyCount: topics.replyCount,
        upvoteCount: topics.upvoteCount,
        createdAt: topics.createdAt,
        isSunk: topics.isSunk,
        hotScore: topics.hotScore,
      })
      .from(topics)
      .where(and(eq(topics.status, "active"), gt(topics.id, afterId)))
      .orderBy(asc(topics.id))
      .limit(batchSize);

    if (rows.length === 0) {
      break;
    }

    const updates: Array<{ id: number; nextScore: number }> = [];
    for (const row of rows) {
      processedCount += 1;
      const nextScore = computeTopicHotScore({
        replyCount: row.replyCount,
        upvoteCount: row.upvoteCount,
        createdAt: row.createdAt,
        now,
        isSunk: row.isSunk,
      });
      if (Math.abs(row.hotScore - nextScore) > 1e-7) {
        updates.push({ id: row.id, nextScore });
      }
    }

    if (updates.length > 0) {
      await db.transaction(async (tx) => {
        const cases = sql.join(
          updates.map((u) => sql`WHEN ${u.id} THEN ${u.nextScore}::double precision`),
          sql` `
        );
        await tx
          .update(topics)
          .set({ hotScore: sql`CASE ${topics.id} ${cases} END` })
          .where(
            inArray(
              topics.id,
              updates.map((u) => u.id)
            )
          );
      });
      updatedCount += updates.length;
    }

    afterId = rows[rows.length - 1]!.id;
    if (rows.length < batchSize) {
      break;
    }
  }

  return { processedCount, updatedCount };
}
