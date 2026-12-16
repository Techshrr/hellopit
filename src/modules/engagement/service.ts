import { and, desc, eq, gt, gte, inArray, or, sql } from "drizzle-orm";
import {
  adjustTargetUpvoteCount,
  getUpvoteTargetMeta,
  resolveUpvoteTargetIds,
} from "@/modules/discussion";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { enqueueOutboxEvent } from "@/shared/outbox";
import {
  privateUserChannel,
  publicGlobalChannel,
  publicNodeChannel,
  publicTabChannel,
  publicTopicChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { EngagementError } from "./errors";
import { loadCreditPolicy, type CreditPolicyConfig } from "./policy";
import { creditLedger, dailyCheckins, upvotes } from "./schema";

export interface EngagementDeps {
  db: Database;
  clock?: Clock;
  creditPolicy?: CreditPolicyConfig | null;
}

export interface UpvoteToggleResult {
  upvoted: boolean;
  upvoteCount: number;
  creditDelta: number;
}

export interface CheckinResult {
  checkedIn: boolean;
  alreadyCheckedIn: boolean;
  checkinDate: string;
  creditAwarded: number;
}

export interface CreditLedgerEntryView {
  id: number;
  delta: number;
  reason: string;
  sourceType: string;
  sourceId: string;
  createdAt: string;
}

export interface CreditSummaryView {
  totalCredit: number;
  checkedInToday: boolean;
  entries: CreditLedgerEntryView[];
}

export interface ViewerUpvotedTargets {
  topicUpvoted: boolean;
  upvotedReplyPublicIds: string[];
}

function getUtcDayRange(now: Date): { dateStr: string; dayStart: Date } {
  const dateStr = now.toISOString().slice(0, 10);
  const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
  return { dateStr, dayStart };
}

async function getPositiveEarnedSince(
  db: Pick<Database, "select">,
  accountId: number,
  since: Date
): Promise<number> {
  const rows = await db
    .select({
      earned: sql<number>`COALESCE(SUM(${creditLedger.delta}), 0)::int`,
    })
    .from(creditLedger)
    .where(
      and(
        eq(creditLedger.accountId, accountId),
        gt(creditLedger.delta, 0),
        gte(creditLedger.createdAt, since)
      )
    );
  return Number(rows[0]?.earned ?? 0);
}

/**
 * 切换 Topic / Reply 的单向正向 Upvote：
 * - 禁止自赞；
 * - TL0 成员仅计赞同数，不产生 Credit；
 * - 互赞冷却与每日获取上限内原子追加或冲正不可变 Credit Ledger；
 * - 通过事务级 pg_advisory_xact_lock + 唯一约束彻底防范并发双记。
 */
export async function toggleUpvote(
  deps: EngagementDeps,
  input: {
    voterAccountId: number;
    voterTrustLevel: number;
    targetType: "topic" | "reply";
    targetPublicId: string;
  }
): Promise<UpvoteToggleResult> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const { dateStr, dayStart } = getUtcDayRange(now);

  const target = await getUpvoteTargetMeta(
    deps.db,
    input.targetType,
    input.targetPublicId
  );
  if (!target) {
    throw new EngagementError("TARGET_NOT_FOUND", 404, "点赞目标不存在或当前不可互动");
  }

  if (target.authorAccountId === input.voterAccountId) {
    throw new EngagementError("SELF_UPVOTE_FORBIDDEN", 403, "不能给自己的内容点赞");
  }

  const policy = await loadCreditPolicy(deps.db, deps.creditPolicy);

  const result = await deps.db.transaction(async (tx) => {
    const pairKey = `upvote:${input.voterAccountId}:${input.targetType}:${target.internalId}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${pairKey}))`);

    const existingRows = await tx
      .select()
      .from(upvotes)
      .where(
        and(
          eq(upvotes.voterAccountId, input.voterAccountId),
          eq(upvotes.targetType, input.targetType),
          eq(upvotes.targetId, target.internalId)
        )
      )
      .limit(1);

    const existing = existingRows[0];

    if (existing) {
      await tx.delete(upvotes).where(eq(upvotes.id, existing.id));

      if (existing.creditAwarded > 0) {
        await tx
          .insert(creditLedger)
          .values({
            accountId: existing.targetAuthorAccountId,
            delta: -existing.creditAwarded,
            reason: "upvote_reversed",
            sourceType: input.targetType,
            sourceId: input.targetPublicId,
            idempotencyKey: `upvote_rev:${existing.id}`,
            createdAt: now,
          })
          .onConflictDoNothing({ target: creditLedger.idempotencyKey });
      }

      const nextCount = await adjustTargetUpvoteCount(
        tx,
        input.targetType,
        target.internalId,
        -1
      );

      return {
        upvoted: false,
        upvoteCount: nextCount,
        creditDelta: -existing.creditAwarded,
      };
    }

    let awarded = 0;

    if (input.voterTrustLevel > 0 && policy) {
      const basePoints =
        input.targetType === "topic"
          ? policy.topicUpvotePoints
          : policy.replyUpvotePoints;

      if (basePoints > 0) {
        let blockedByMutual = false;

        if (policy.mutualUpvoteCooldownMinutes > 0) {
          const mutualCutoff = new Date(
            now.getTime() - policy.mutualUpvoteCooldownMinutes * 60 * 1000
          );
          const reciprocal = await tx
            .select({ id: upvotes.id })
            .from(upvotes)
            .where(
              and(
                eq(upvotes.voterAccountId, target.authorAccountId),
                eq(upvotes.targetAuthorAccountId, input.voterAccountId),
                gte(upvotes.createdAt, mutualCutoff)
              )
            )
            .limit(1);

          if (reciprocal.length > 0) {
            blockedByMutual = true;
          }
        }

        if (!blockedByMutual) {
          const capKey = `daily_cap:${target.authorAccountId}:${dateStr}`;
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${capKey}))`);

          const earnedToday = await getPositiveEarnedSince(
            tx,
            target.authorAccountId,
            dayStart
          );
          const remaining = Math.max(0, policy.dailyCreditCap - earnedToday);
          awarded = Math.min(basePoints, remaining);
        }
      }
    }

    const inserted = await tx
      .insert(upvotes)
      .values({
        voterAccountId: input.voterAccountId,
        targetType: input.targetType,
        targetId: target.internalId,
        targetAuthorAccountId: target.authorAccountId,
        creditAwarded: awarded,
        createdAt: now,
      })
      .returning({ id: upvotes.id });

    const upvoteRow = inserted[0]!;

    if (awarded > 0) {
      await tx
        .insert(creditLedger)
        .values({
          accountId: target.authorAccountId,
          delta: awarded,
          reason: "upvote_received",
          sourceType: input.targetType,
          sourceId: input.targetPublicId,
          idempotencyKey: `upvote:${upvoteRow.id}`,
          createdAt: now,
        })
        .onConflictDoNothing({ target: creditLedger.idempotencyKey });
    }

    const nextCount = await adjustTargetUpvoteCount(
      tx,
      input.targetType,
      target.internalId,
      1
    );

    await enqueueOutboxEvent(tx, {
      eventType: "notification.upvote_received",
      idempotencyKey: `upvote_notify:${upvoteRow.id}`,
      payload: {
        targetType: input.targetType,
        targetPublicId: input.targetPublicId,
        topicPublicId: target.topicPublicId,
        floor: target.floor,
        recipientAccountId: target.authorAccountId,
        voterAccountId: input.voterAccountId,
        titleExcerpt: target.titleExcerpt,
      },
      clock,
    });

    return {
      upvoted: true,
      upvoteCount: nextCount,
      creditDelta: awarded,
    };
  });

  const publicChannels = [
    publicTopicChannel(target.topicPublicId),
    publicGlobalChannel(),
    ...(target.nodeSlug ? [publicNodeChannel(target.nodeSlug)] : []),
    ...(target.tabSlug ? [publicTabChannel(target.tabSlug)] : []),
  ];
  await publishRealtimeEvent(publicChannels, "topic.engagement_changed", "community", {
    targetType: input.targetType,
    targetPublicId: input.targetPublicId,
    topicPublicId: target.topicPublicId,
    upvoteCount: result.upvoteCount,
    upvoted: result.upvoted,
  });

  if (result.creditDelta !== 0) {
    await publishRealtimeEvent(
      privateUserChannel(target.authorAccountId),
      "engagement.credit_updated",
      "user",
      {
        accountId: target.authorAccountId,
        creditDelta: result.creditDelta,
        reason: result.upvoted ? "upvote_received" : "upvote_reversed",
      }
    );
  }

  return result;
}

/**
 * 每日签到：并发锁 + 每日唯一约束 + Ledger 幂等键，保证每日最多产出 1 笔流水。
 */
export async function performDailyCheckin(
  deps: EngagementDeps,
  input: { accountId: number }
): Promise<CheckinResult> {
  const policy = await loadCreditPolicy(deps.db, deps.creditPolicy);
  if (!policy) {
    throw new EngagementError(
      "CREDIT_POLICY_NOT_CONFIGURED",
      503,
      "系统尚未配置每日签到积分策略"
    );
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const { dateStr, dayStart } = getUtcDayRange(now);

  const result = await deps.db.transaction(async (tx) => {
    const checkinLock = `checkin:${input.accountId}:${dateStr}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${checkinLock}))`);

    const existing = await tx
      .select({ id: dailyCheckins.id })
      .from(dailyCheckins)
      .where(
        and(
          eq(dailyCheckins.accountId, input.accountId),
          eq(dailyCheckins.checkinDate, dateStr)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return {
        checkedIn: false,
        alreadyCheckedIn: true,
        checkinDate: dateStr,
        creditAwarded: 0,
      };
    }

    const capKey = `daily_cap:${input.accountId}:${dateStr}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${capKey}))`);
    const earnedToday = await getPositiveEarnedSince(tx, input.accountId, dayStart);
    const remaining = Math.max(0, policy.dailyCreditCap - earnedToday);
    const awarded = Math.min(policy.checkinPoints, remaining);

    const inserted = await tx
      .insert(dailyCheckins)
      .values({
        accountId: input.accountId,
        checkinDate: dateStr,
        creditAwarded: awarded,
        createdAt: now,
      })
      .onConflictDoNothing({
        target: [dailyCheckins.accountId, dailyCheckins.checkinDate],
      })
      .returning({ id: dailyCheckins.id });

    if (inserted.length === 0) {
      return {
        checkedIn: false,
        alreadyCheckedIn: true,
        checkinDate: dateStr,
        creditAwarded: 0,
      };
    }

    if (awarded > 0) {
      await tx
        .insert(creditLedger)
        .values({
          accountId: input.accountId,
          delta: awarded,
          reason: "daily_checkin",
          sourceType: "checkin",
          sourceId: dateStr,
          idempotencyKey: `checkin:${input.accountId}:${dateStr}`,
          createdAt: now,
        })
        .onConflictDoNothing({ target: creditLedger.idempotencyKey });
    }

    return {
      checkedIn: true,
      alreadyCheckedIn: false,
      checkinDate: dateStr,
      creditAwarded: awarded,
    };
  });

  if (result.checkedIn) {
    await publishRealtimeEvent(
      privateUserChannel(input.accountId),
      "engagement.credit_updated",
      "user",
      {
        accountId: input.accountId,
        creditDelta: result.creditAwarded,
        reason: "daily_checkin",
        checkinDate: result.checkinDate,
      }
    );
  }

  return result;
}

export async function getAccountCreditSummary(
  db: Pick<Database, "select">,
  accountId: number,
  limit = 30,
  now: Date = new Date()
): Promise<CreditSummaryView> {
  const { dateStr } = getUtcDayRange(now);
  const [sumRows, entryRows, checkinRows] = await Promise.all([
    db
      .select({
        total: sql<number>`COALESCE(SUM(${creditLedger.delta}), 0)::int`,
      })
      .from(creditLedger)
      .where(eq(creditLedger.accountId, accountId)),
    db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.accountId, accountId))
      .orderBy(desc(creditLedger.id))
      .limit(Math.min(100, Math.max(1, limit))),
    db
      .select({ id: dailyCheckins.id })
      .from(dailyCheckins)
      .where(
        and(
          eq(dailyCheckins.accountId, accountId),
          eq(dailyCheckins.checkinDate, dateStr)
        )
      )
      .limit(1),
  ]);

  return {
    totalCredit: Number(sumRows[0]?.total ?? 0),
    checkedInToday: checkinRows.length > 0,
    entries: entryRows.map((row) => ({
      id: row.id,
      delta: row.delta,
      reason: row.reason,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/**
 * 批量查询当前浏览者对主题及当前页回复的点赞状态，避免详情页 N+1 查询。
 */
export async function listViewerUpvotedTargets(
  db: Pick<Database, "select">,
  voterAccountId: number,
  input: { topicPublicId?: string; replyPublicIds?: string[] }
): Promise<ViewerUpvotedTargets> {
  const { topicInternalId, replyMap } = await resolveUpvoteTargetIds(db, input);
  const replyInternalIds = Array.from(replyMap.keys());

  const conditions = [];
  if (topicInternalId !== null) {
    conditions.push(
      and(eq(upvotes.targetType, "topic"), eq(upvotes.targetId, topicInternalId))
    );
  }
  if (replyInternalIds.length > 0) {
    conditions.push(
      and(eq(upvotes.targetType, "reply"), inArray(upvotes.targetId, replyInternalIds))
    );
  }

  if (conditions.length === 0) {
    return { topicUpvoted: false, upvotedReplyPublicIds: [] };
  }

  const rows = await db
    .select({
      targetType: upvotes.targetType,
      targetId: upvotes.targetId,
    })
    .from(upvotes)
    .where(
      and(
        eq(upvotes.voterAccountId, voterAccountId),
        conditions.length === 1 ? conditions[0] : or(...conditions)
      )
    );

  let topicUpvoted = false;
  const upvotedReplyPublicIds: string[] = [];

  for (const row of rows) {
    if (row.targetType === "topic" && row.targetId === topicInternalId) {
      topicUpvoted = true;
    } else if (row.targetType === "reply") {
      const publicId = replyMap.get(row.targetId);
      if (publicId) {
        upvotedReplyPublicIds.push(publicId);
      }
    }
  }

  return { topicUpvoted, upvotedReplyPublicIds };
}
