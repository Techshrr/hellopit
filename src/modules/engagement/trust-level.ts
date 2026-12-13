import { inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getAccountContentContributionStats } from "@/modules/discussion";
import {
  applyAutomaticTrustLevel,
  listAccountsForTrustEvaluation,
} from "@/modules/identity";
import { systemClock, type Clock } from "@/shared/clock";
import { getSystemConfig } from "@/shared/config/system-config-store";
import type { Database } from "@/shared/db";
import { creditLedger, dailyCheckins } from "./schema";

export const TRUST_LEVEL_POLICY_CONFIG_KEY = "engagement.trust_level_policy" as const;

export const trustLevelThresholdSchema = z.object({
  level: z.number().int().min(1).max(7),
  minAccountAgeDays: z.number().int().min(0),
  minActiveDays: z.number().int().min(0),
  minCredit: z.number().int().min(0),
  minContentCount: z.number().int().min(0),
  maxViolations: z.number().int().min(0).optional(),
});

export const trustLevelPolicySchema = z.object({
  levels: z.array(trustLevelThresholdSchema).min(1).max(7),
});

export type TrustLevelThreshold = z.infer<typeof trustLevelThresholdSchema>;
export type TrustLevelPolicyConfig = z.infer<typeof trustLevelPolicySchema>;

export interface TrustLevelMetrics {
  accountAgeDays: number;
  activeDays: number;
  totalCredit: number;
  contentCount: number;
  violationCount: number;
}

export interface TrustEvaluationBatchSummary {
  skipped: boolean;
  reason?: string;
  evaluatedCount: number;
  updatedCount: number;
  skippedManualOverrideCount: number;
}

export async function loadTrustLevelPolicy(
  db: Database,
  override?: TrustLevelPolicyConfig | null
): Promise<TrustLevelPolicyConfig | null> {
  if (override !== undefined) {
    return override;
  }
  const raw = await getSystemConfig<unknown>(db, TRUST_LEVEL_POLICY_CONFIG_KEY);
  if (!raw) {
    return null;
  }
  const parsed = trustLevelPolicySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * 纯函数 TL0–TL7 八级信任等级评估器：
 * 完全依赖配置化规则阈值，不在源码中固化未批准数值；按从高到低匹配最高满足条件等级。
 */
export function evaluateTrustLevel(
  metrics: TrustLevelMetrics,
  policy: TrustLevelPolicyConfig
): number {
  const sorted = [...policy.levels].sort((a, b) => b.level - a.level);

  for (const rule of sorted) {
    const withinViolationLimit =
      rule.maxViolations === undefined || metrics.violationCount <= rule.maxViolations;

    if (
      withinViolationLimit &&
      metrics.accountAgeDays >= rule.minAccountAgeDays &&
      metrics.activeDays >= rule.minActiveDays &&
      metrics.totalCredit >= rule.minCredit &&
      metrics.contentCount >= rule.minContentCount
    ) {
      return rule.level;
    }
  }

  return 0;
}

/**
 * 批量幂等执行 TL0–TL7 自动评估 Worker 任务：
 * - 策略未配置时安全跳过；
 * - 对手动覆盖账号严禁覆写，记录跳过计数；
 * - 批量聚合 Credit、活跃天数与发帖/回复贡献，无 N+1 查询。
 */
export async function runTrustLevelEvaluationBatch(deps: {
  db: Database;
  clock?: Clock;
  policy?: TrustLevelPolicyConfig | null;
  batchSize?: number;
  violationCountByAccount?: Map<number, number>;
}): Promise<TrustEvaluationBatchSummary> {
  const policy = await loadTrustLevelPolicy(deps.db, deps.policy);
  if (!policy) {
    return {
      skipped: true,
      reason: "POLICY_NOT_CONFIGURED",
      evaluatedCount: 0,
      updatedCount: 0,
      skippedManualOverrideCount: 0,
    };
  }

  const now = (deps.clock ?? systemClock).now();
  const batchSize = Math.min(200, Math.max(10, deps.batchSize ?? 100));

  let afterId = 0;
  let evaluatedCount = 0;
  let updatedCount = 0;
  let skippedManualOverrideCount = 0;

  while (true) {
    const batch = await listAccountsForTrustEvaluation(deps.db, {
      afterId,
      limit: batchSize,
    });
    if (batch.length === 0) {
      break;
    }

    const accountIds = batch.map((item) => item.accountId);

    const [creditRows, checkinDateRows, contentStatsMap] = await Promise.all([
      deps.db
        .select({
          accountId: creditLedger.accountId,
          totalCredit: sql<number>`COALESCE(SUM(${creditLedger.delta}), 0)::int`,
        })
        .from(creditLedger)
        .where(inArray(creditLedger.accountId, accountIds))
        .groupBy(creditLedger.accountId),
      deps.db
        .select({
          accountId: dailyCheckins.accountId,
          checkinDate: dailyCheckins.checkinDate,
        })
        .from(dailyCheckins)
        .where(inArray(dailyCheckins.accountId, accountIds)),
      getAccountContentContributionStats(deps.db, accountIds),
    ]);

    const creditMap = new Map<number, number>(
      creditRows.map((row) => [row.accountId, Number(row.totalCredit ?? 0)])
    );
    const checkinDatesMap = new Map<number, Set<string>>();
    for (const row of checkinDateRows) {
      let set = checkinDatesMap.get(row.accountId);
      if (!set) {
        set = new Set<string>();
        checkinDatesMap.set(row.accountId, set);
      }
      set.add(row.checkinDate);
    }

    for (const account of batch) {
      evaluatedCount += 1;

      if (account.manualTrustLevelOverride !== null) {
        skippedManualOverrideCount += 1;
        continue;
      }

      const contentStats = contentStatsMap.get(account.accountId);
      const activeDaySet = new Set<string>(checkinDatesMap.get(account.accountId) ?? []);
      if (contentStats) {
        for (const d of contentStats.activeDates) {
          activeDaySet.add(d);
        }
      }

      const ageDays = Math.max(
        0,
        Math.floor((now.getTime() - account.createdAt.getTime()) / (24 * 3600 * 1000))
      );

      const evaluatedLevel = evaluateTrustLevel(
        {
          accountAgeDays: ageDays,
          activeDays: activeDaySet.size,
          totalCredit: creditMap.get(account.accountId) ?? 0,
          contentCount: contentStats ? contentStats.topicCount + contentStats.replyCount : 0,
          violationCount: deps.violationCountByAccount?.get(account.accountId) ?? 0,
        },
        policy
      );

      const applyRes = await applyAutomaticTrustLevel(deps.db, {
        accountId: account.accountId,
        evaluatedLevel,
        now,
      });

      if (applyRes.skippedByManualOverride) {
        skippedManualOverrideCount += 1;
      } else if (applyRes.updated) {
        updatedCount += 1;
      }
    }

    afterId = batch[batch.length - 1]!.accountId;
    if (batch.length < batchSize) {
      break;
    }
  }

  return {
    skipped: false,
    evaluatedCount,
    updatedCount,
    skippedManualOverrideCount,
  };
}
