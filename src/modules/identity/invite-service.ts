import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { systemClock } from "@/shared/clock";
import {
  getSystemConfig,
  upsertSystemConfig,
} from "@/shared/config/system-config-store";
import type { Database } from "@/shared/db";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { generateOpaqueToken, hashSecretToken } from "@/shared/security";
import { IdentityError } from "./errors";
import { accounts, inviteCodes } from "./schema";

export const REGISTRATION_POLICY_CONFIG_KEY = "identity.registration_policy";

export type RegistrationMode = "open" | "invite_only";

export interface RegistrationPolicyConfig {
  mode: RegistrationMode;
}

export interface InviteCodeItem {
  publicId: string;
  codePreview: string;
  note: string;
  status: "unused" | "used" | "revoked" | "expired";
  usedByUsername: string | null;
  usedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreatedInviteCodeResult {
  publicId: string;
  code: string;
  codePreview: string;
  note: string;
  expiresAt: string | null;
  createdAt: string;
}

type DbOrTx = Pick<Database, "select" | "update" | "insert">;

function normalizeInviteCodeInput(rawCode: string): string {
  return rawCode.trim().toUpperCase();
}

function buildInviteCodeString(): string {
  // 20 位高熵可读大写令牌，便于人工复制或测试使用
  const raw = generateOpaqueToken(12)
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 16);
  return `HP-${raw}`;
}

export async function getRegistrationPolicy(
  db: Pick<Database, "select">
): Promise<RegistrationPolicyConfig> {
  const stored = await getSystemConfig<{ mode?: unknown }>(
    db,
    REGISTRATION_POLICY_CONFIG_KEY
  );
  if (stored?.mode === "invite_only") {
    return { mode: "invite_only" };
  }
  return { mode: "open" };
}

export async function setRegistrationPolicy(
  db: Pick<Database, "select" | "insert">,
  mode: RegistrationMode
): Promise<RegistrationPolicyConfig> {
  if (mode !== "open" && mode !== "invite_only") {
    throw new IdentityError(
      "INVALID_REGISTRATION_MODE",
      400,
      "注册模式必须是 open 或 invite_only"
    );
  }
  const value: RegistrationPolicyConfig = { mode };
  await upsertSystemConfig(
    db,
    REGISTRATION_POLICY_CONFIG_KEY,
    value,
    "注册准入模式：open（开放注册）或 invite_only（仅限一次性邀请码）"
  );
  return value;
}

export async function createInviteCode(
  db: Database,
  input: {
    createdByAccountId: number;
    note?: string;
    expiresInHours?: number | null;
    now?: Date;
  }
): Promise<CreatedInviteCodeResult> {
  const now = input.now ?? systemClock.now();
  const note = (input.note ?? "").trim().slice(0, 160);
  let expiresAt: Date | null = null;
  if (input.expiresInHours !== undefined && input.expiresInHours !== null) {
    if (!Number.isFinite(input.expiresInHours) || input.expiresInHours <= 0) {
      throw new IdentityError("INVALID_EXPIRES_AT", 400, "邀请码有效期必须大于 0 小时");
    }
    expiresAt = new Date(now.getTime() + Math.floor(input.expiresInHours * 3600 * 1000));
  }

  const rawCode = buildInviteCodeString();
  const codeHash = hashSecretToken(rawCode);
  const codePreview = `${rawCode.slice(0, 7)}...${rawCode.slice(-4)}`;

  const created = await withPublicIdCollisionRetry(async (publicId) => {
    const inserted = await db
      .insert(inviteCodes)
      .values({
        publicId,
        codeHash,
        codePreview,
        note,
        createdByAccountId: input.createdByAccountId,
        expiresAt,
        createdAt: now,
      })
      .returning({
        publicId: inviteCodes.publicId,
        codePreview: inviteCodes.codePreview,
        note: inviteCodes.note,
        expiresAt: inviteCodes.expiresAt,
        createdAt: inviteCodes.createdAt,
      });
    return inserted[0]!;
  });

  return {
    publicId: created.publicId,
    code: rawCode,
    codePreview: created.codePreview,
    note: created.note,
    expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function listInviteCodes(
  db: Database,
  options: { limit?: number; now?: Date } = {}
): Promise<InviteCodeItem[]> {
  const now = options.now ?? systemClock.now();
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));

  const rows = await db
    .select({
      publicId: inviteCodes.publicId,
      codePreview: inviteCodes.codePreview,
      note: inviteCodes.note,
      usedAt: inviteCodes.usedAt,
      revokedAt: inviteCodes.revokedAt,
      expiresAt: inviteCodes.expiresAt,
      createdAt: inviteCodes.createdAt,
      usedByUsername: accounts.username,
    })
    .from(inviteCodes)
    .leftJoin(accounts, eq(inviteCodes.usedByAccountId, accounts.id))
    .orderBy(desc(inviteCodes.createdAt), desc(inviteCodes.id))
    .limit(limit);

  return rows.map((row) => {
    let status: InviteCodeItem["status"] = "unused";
    if (row.usedAt !== null) {
      status = "used";
    } else if (row.revokedAt !== null) {
      status = "revoked";
    } else if (row.expiresAt !== null && row.expiresAt <= now) {
      status = "expired";
    }

    return {
      publicId: row.publicId,
      codePreview: row.codePreview,
      note: row.note,
      status,
      usedByUsername: row.usedByUsername ?? null,
      usedAt: row.usedAt ? row.usedAt.toISOString() : null,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

export async function revokeInviteCode(
  db: Database,
  publicId: string,
  now: Date = systemClock.now()
): Promise<{ publicId: string; codePreview: string }> {
  const updated = await db
    .update(inviteCodes)
    .set({ revokedAt: now })
    .where(
      and(
        eq(inviteCodes.publicId, publicId.trim()),
        isNull(inviteCodes.usedAt),
        isNull(inviteCodes.revokedAt)
      )
    )
    .returning({
      publicId: inviteCodes.publicId,
      codePreview: inviteCodes.codePreview,
    });

  const row = updated[0];
  if (!row) {
    throw new IdentityError(
      "INVITE_CODE_NOT_FOUND_OR_USED",
      404,
      "邀请码不存在、已使用或已被作废"
    );
  }
  return row;
}

/**
 * 在账号注册事务中原子核销一次性邀请码：
 * 依赖 PostgreSQL 唯一更新行锁，确保高并发抢注同一邀请码时仅首个请求成功，其余立即失败回滚。
 */
export async function consumeInviteCodeInTx(
  tx: DbOrTx,
  input: { rawCode: string; accountId: number; now: Date }
): Promise<{ invitePublicId: string }> {
  const normalized = normalizeInviteCodeInput(input.rawCode);
  if (!normalized) {
    throw new IdentityError("INVITE_CODE_REQUIRED", 403, "当前站点仅开放邀请码注册，请填写有效邀请码");
  }

  const codeHash = hashSecretToken(normalized);
  const consumed = await tx
    .update(inviteCodes)
    .set({
      usedByAccountId: input.accountId,
      usedAt: input.now,
    })
    .where(
      and(
        eq(inviteCodes.codeHash, codeHash),
        isNull(inviteCodes.usedAt),
        isNull(inviteCodes.revokedAt),
        or(isNull(inviteCodes.expiresAt), gt(inviteCodes.expiresAt, input.now))
      )
    )
    .returning({
      publicId: inviteCodes.publicId,
    });

  const row = consumed[0];
  if (!row) {
    throw new IdentityError(
      "INVITE_CODE_INVALID",
      403,
      "邀请码无效、已过期、已被作废或已被他人抢先使用"
    );
  }

  return { invitePublicId: row.publicId };
}
