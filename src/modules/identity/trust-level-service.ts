import { and, asc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import type Redis from "ioredis";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { IdentityError } from "./errors";
import { accounts } from "./schema";
import { revokeAllSessionsForAccount } from "./session-store";

export interface TrustEvaluationAccountItem {
  accountId: number;
  publicId: string;
  trustLevel: number;
  manualTrustLevelOverride: number | null;
  createdAt: Date;
}

export interface ApplyAutomaticTrustLevelResult {
  updated: boolean;
  skippedByManualOverride: boolean;
  previousLevel: number;
  effectiveLevel: number;
}

export interface AccountTrustLevelOverview {
  effectiveLevel: number;
  automaticLevel: number;
  manualOverride: boolean;
  manualReason: string | null;
  manualUpdatedAt: string | null;
}

function assertValidTrustLevel(level: number): void {
  if (!Number.isInteger(level) || level < 0 || level > 7) {
    throw new IdentityError(
      "INVALID_TRUST_LEVEL",
      400,
      "信任等级必须是 0 到 7 之间的整数"
    );
  }
}

/**
 * Admin 手动覆盖用户 Trust Level：
 * 独立记录 manual_trust_level_override、原因与更新时间，生效期间自动评估 Worker 严禁覆写。
 */
export async function setManualTrustLevelOverride(
  db: Database,
  input: {
    accountId: number;
    targetLevel: number;
    reason: string;
    now?: Date;
  }
): Promise<AccountTrustLevelOverview> {
  assertValidTrustLevel(input.targetLevel);
  const reason = input.reason.trim();
  if (reason.length === 0) {
    throw new IdentityError("INVALID_REASON", 400, "手动调整信任等级必须填写原因");
  }
  const now = input.now ?? systemClock.now();

  const rows = await db
    .update(accounts)
    .set({
      manualTrustLevelOverride: input.targetLevel,
      manualTrustLevelReason: reason,
      manualTrustLevelUpdatedAt: now,
      updatedAt: now,
    })
    .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
    .returning({
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      manualTrustLevelReason: accounts.manualTrustLevelReason,
      manualTrustLevelUpdatedAt: accounts.manualTrustLevelUpdatedAt,
    });

  const row = rows[0];
  if (!row) {
    throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
  }

  return {
    effectiveLevel: row.manualTrustLevelOverride ?? row.trustLevel,
    automaticLevel: row.trustLevel,
    manualOverride: row.manualTrustLevelOverride !== null,
    manualReason: row.manualTrustLevelReason,
    manualUpdatedAt: row.manualTrustLevelUpdatedAt
      ? row.manualTrustLevelUpdatedAt.toISOString()
      : null,
  };
}

/**
 * 解除管理员手动覆盖：清空覆盖字段，由后续自动评估 Worker 恢复按规则更新等级。
 */
export async function clearManualTrustLevelOverride(
  db: Database,
  input: { accountId: number; now?: Date }
): Promise<AccountTrustLevelOverview> {
  const now = input.now ?? systemClock.now();
  const rows = await db
    .update(accounts)
    .set({
      manualTrustLevelOverride: null,
      manualTrustLevelReason: null,
      manualTrustLevelUpdatedAt: now,
      updatedAt: now,
    })
    .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
    .returning({
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      manualTrustLevelReason: accounts.manualTrustLevelReason,
      manualTrustLevelUpdatedAt: accounts.manualTrustLevelUpdatedAt,
    });

  const row = rows[0];
  if (!row) {
    throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
  }

  return {
    effectiveLevel: row.trustLevel,
    automaticLevel: row.trustLevel,
    manualOverride: false,
    manualReason: null,
    manualUpdatedAt: row.manualTrustLevelUpdatedAt
      ? row.manualTrustLevelUpdatedAt.toISOString()
      : null,
  };
}

/**
 * 自动评估写入接口：数据库 WHERE 条件强制检查 manual_trust_level_override IS NULL，
 * 即使并发写入也绝不会覆写管理员手动设定等级。
 */
export async function applyAutomaticTrustLevel(
  db: Database,
  input: {
    accountId: number;
    evaluatedLevel: number;
    now?: Date;
  }
): Promise<ApplyAutomaticTrustLevelResult> {
  assertValidTrustLevel(input.evaluatedLevel);
  const now = input.now ?? systemClock.now();

  const currentRows = await db
    .select({
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
    })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
    .limit(1);

  const current = currentRows[0];
  if (!current) {
    return {
      updated: false,
      skippedByManualOverride: false,
      previousLevel: 0,
      effectiveLevel: 0,
    };
  }

  if (current.manualTrustLevelOverride !== null) {
    return {
      updated: false,
      skippedByManualOverride: true,
      previousLevel: current.manualTrustLevelOverride,
      effectiveLevel: current.manualTrustLevelOverride,
    };
  }

  if (current.trustLevel === input.evaluatedLevel) {
    return {
      updated: false,
      skippedByManualOverride: false,
      previousLevel: current.trustLevel,
      effectiveLevel: current.trustLevel,
    };
  }

  const updatedRows = await db
    .update(accounts)
    .set({
      trustLevel: input.evaluatedLevel,
      updatedAt: now,
    })
    .where(
      and(
        eq(accounts.id, input.accountId),
        isNull(accounts.deletedAt),
        isNull(accounts.manualTrustLevelOverride),
        sql`${accounts.trustLevel} <> ${input.evaluatedLevel}`
      )
    )
    .returning({ trustLevel: accounts.trustLevel });

  if (updatedRows.length === 0) {
    const refreshed = await db
      .select({
        trustLevel: accounts.trustLevel,
        manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      })
      .from(accounts)
      .where(eq(accounts.id, input.accountId))
      .limit(1);
    const snap = refreshed[0];
    return {
      updated: false,
      skippedByManualOverride: snap?.manualTrustLevelOverride !== null,
      previousLevel: current.trustLevel,
      effectiveLevel: snap?.manualTrustLevelOverride ?? snap?.trustLevel ?? current.trustLevel,
    };
  }

  return {
    updated: true,
    skippedByManualOverride: false,
    previousLevel: current.trustLevel,
    effectiveLevel: updatedRows[0]!.trustLevel,
  };
}

export async function listAccountsForTrustEvaluation(
  db: Pick<Database, "select">,
  options: { afterId?: number; limit?: number } = {}
): Promise<TrustEvaluationAccountItem[]> {
  const afterId = options.afterId ?? 0;
  const limit = Math.min(200, Math.max(1, options.limit ?? 100));

  const rows = await db
    .select({
      accountId: accounts.id,
      publicId: accounts.publicId,
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      createdAt: accounts.createdAt,
    })
    .from(accounts)
    .where(
      and(
        gt(accounts.id, afterId),
        isNull(accounts.deletedAt),
        isNotNull(accounts.emailVerifiedAt),
        eq(accounts.status, "active")
      )
    )
    .orderBy(asc(accounts.id))
    .limit(limit);

  return rows;
}

export async function getAccountTrustLevelOverview(
  db: Pick<Database, "select">,
  accountId: number
): Promise<AccountTrustLevelOverview | null> {
  const rows = await db
    .select({
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      manualTrustLevelReason: accounts.manualTrustLevelReason,
      manualTrustLevelUpdatedAt: accounts.manualTrustLevelUpdatedAt,
    })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    effectiveLevel: row.manualTrustLevelOverride ?? row.trustLevel,
    automaticLevel: row.trustLevel,
    manualOverride: row.manualTrustLevelOverride !== null,
    manualReason: row.manualTrustLevelReason,
    manualUpdatedAt: row.manualTrustLevelUpdatedAt
      ? row.manualTrustLevelUpdatedAt.toISOString()
      : null,
  };
}

export interface AccountModerationProfile {
  accountId: number;
  publicId: string;
  username: string;
  role: string;
  trustLevel: number;
  status: string;
  mutedUntil: Date | null;
}

/**
 * 校验发帖/回复者是否处于有效禁言期内；禁言期内抛出 403 ACCOUNT_MUTED。
 */
export async function assertAccountNotMuted(
  db: Pick<Database, "select">,
  accountId: number,
  now: Date = systemClock.now()
): Promise<void> {
  const rows = await db
    .select({ mutedUntil: accounts.mutedUntil })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
    .limit(1);

  const mutedUntil = rows[0]?.mutedUntil ?? null;
  if (mutedUntil && mutedUntil > now) {
    throw new IdentityError(
      "ACCOUNT_MUTED",
      403,
      `账户当前处于禁言期内（至 ${mutedUntil.toISOString().slice(0, 16).replace("T", " ")} UTC），暂不允许发布内容`
    );
  }
}

export async function getAccountModerationProfile(
  db: Pick<Database, "select">,
  publicId: string
): Promise<AccountModerationProfile | null> {
  const rows = await db
    .select({
      accountId: accounts.id,
      publicId: accounts.publicId,
      username: accounts.username,
      role: accounts.role,
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      status: accounts.status,
      mutedUntil: accounts.mutedUntil,
    })
    .from(accounts)
    .where(and(eq(accounts.publicId, publicId), isNull(accounts.deletedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    accountId: row.accountId,
    publicId: row.publicId,
    username: row.username,
    role: row.role,
    trustLevel: row.manualTrustLevelOverride ?? row.trustLevel,
    status: row.status,
    mutedUntil: row.mutedUntil,
  };
}

export async function setAccountMuteUntil(
  db: Database,
  input: { accountId: number; mutedUntil: Date | null; now?: Date }
): Promise<{ previousMutedUntil: Date | null; mutedUntil: Date | null }> {
  const now = input.now ?? systemClock.now();
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ mutedUntil: accounts.mutedUntil })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);
    const prev = existing[0];
    if (!prev) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
    }

    await tx
      .update(accounts)
      .set({ mutedUntil: input.mutedUntil, updatedAt: now })
      .where(eq(accounts.id, input.accountId));

    return {
      previousMutedUntil: prev.mutedUntil,
      mutedUntil: input.mutedUntil,
    };
  });
}

export interface PermanentBanResult {
  accountPublicId: string;
  previousStatus: string;
  newStatus: "banned";
  revokedSessions: number;
}

/**
 * 永久封禁账户：
 * 将 accounts.status 更新为 banned（banned_until 置空代表永久），并立即销毁该账户下全部 PG 与 Redis Session。
 */
export async function banAccountPermanently(
  deps: { db: Database; redis: Redis; clock?: Clock },
  input: { accountId: number; now?: Date }
): Promise<PermanentBanResult> {
  const now = input.now ?? (deps.clock ?? systemClock).now();

  const updated = await deps.db.transaction(async (tx) => {
    const existing = await tx
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        status: accounts.status,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(eq(accounts.id, input.accountId))
      .for("update")
      .limit(1);

    const row = existing[0];
    if (!row) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
    }
    if (row.deletedAt !== null || row.status === "deleted") {
      throw new IdentityError("ACCOUNT_DELETED", 409, "目标账户已注销");
    }
    if (row.status === "banned") {
      throw new IdentityError("ACCOUNT_ALREADY_BANNED", 409, "目标账户已被永久封禁");
    }

    await tx
      .update(accounts)
      .set({
        status: "banned",
        bannedUntil: null,
        updatedAt: now,
      })
      .where(eq(accounts.id, row.id));

    return {
      publicId: row.publicId,
      previousStatus: row.status,
    };
  });

  const revokedSessions = await revokeAllSessionsForAccount(
    { db: deps.db, redis: deps.redis, clock: deps.clock },
    input.accountId
  );

  return {
    accountPublicId: updated.publicId,
    previousStatus: updated.previousStatus,
    newStatus: "banned",
    revokedSessions,
  };
}

/**
 * 授予或撤销账户的社区 Moderator 角色（Admin 账号及已注销/封禁账号不可通过此方法变更）。
 */
export async function setAccountModeratorRole(
  db: Database,
  input: {
    accountId: number;
    role: "member" | "moderator";
    now?: Date;
  }
): Promise<{ previousRole: string; newRole: "member" | "moderator" }> {
  const now = input.now ?? systemClock.now();
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({
        id: accounts.id,
        role: accounts.role,
        status: accounts.status,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(eq(accounts.id, input.accountId))
      .for("update")
      .limit(1);

    const row = existing[0];
    if (!row || row.deletedAt !== null || row.status === "deleted") {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在或已注销");
    }
    if (row.status === "banned") {
      throw new IdentityError("ACCOUNT_BANNED", 409, "已封禁账户不可变更版主权限");
    }
    if (row.role === "admin") {
      throw new IdentityError("CANNOT_MODIFY_ADMIN_ROLE", 403, "不可变更 Admin 账户角色");
    }

    await tx
      .update(accounts)
      .set({ role: input.role, updatedAt: now })
      .where(eq(accounts.id, row.id));

    return {
      previousRole: row.role,
      newRole: input.role,
    };
  });
}
