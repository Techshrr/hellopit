import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type Redis from "ioredis";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  consumeRateLimit,
  generateOpaqueToken,
  hashPassword,
  hashSecretToken,
} from "@/shared/security";
import { isEmailAllowlistConfigured } from "./email-allowlist-service";
import { IdentityError } from "./errors";
import { accounts, setupBootstrapTokens } from "./schema";
import { createStatefulSession } from "./session-store";
import type { AuthSessionResult } from "./service";
import { assertValidUsername } from "./validators";

const logger = createLogger("identity-setup");

export interface SystemInitializationStatus {
  initialized: boolean;
  adminCount: number;
  allowlistConfigured: boolean;
  hasPendingSetupToken: boolean;
}

export interface IssuedSetupTokenResult {
  publicId: string;
  rawSetupToken: string;
  expiresAt: string;
  issuedBy: string;
}

export interface CompleteInitialSetupInput {
  setupToken: string;
  username: string;
  password: string;
  remoteIp?: string;
  userAgent?: string;
}

/**
 * 查询系统初始化就绪状态（供 `/setup`、`/login` 与运维探针安全使用，不暴露任何敏感凭证）。
 */
export async function getSystemInitializationStatus(
  db: Database,
  clock: Clock = systemClock
): Promise<SystemInitializationStatus> {
  const now = clock.now();
  const [adminCountRows, allowlistConfigured, pendingTokenRows] = await Promise.all([
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(accounts)
      .where(and(eq(accounts.role, "admin"), isNull(accounts.deletedAt))),
    isEmailAllowlistConfigured(db),
    db
      .select({ id: setupBootstrapTokens.id })
      .from(setupBootstrapTokens)
      .where(
        and(
          isNull(setupBootstrapTokens.consumedAt),
          gt(setupBootstrapTokens.expiresAt, now)
        )
      )
      .limit(1),
  ]);

  const adminCount = adminCountRows[0]?.cnt ?? 0;
  return {
    initialized: adminCount > 0,
    adminCount,
    allowlistConfigured,
    hasPendingSetupToken: adminCount === 0 && pendingTokenRows.length > 0,
  };
}

/**
 * 签发一次性首位 Super Admin 初始化凭证：
 * - 数据库仅保存 SHA-256 哈希，明文一次性返回供本地终端展示；
 * - 若系统已存在活跃 Admin 账户，强制拒绝 `409 ALREADY_INITIALIZED`；
 * - 新签发会作废此前未消费的一次性凭证，保证单次有效与短时效。
 */
export async function issueSetupBootstrapToken(
  db: Database,
  input: {
    issuedBy: string;
    ttlMinutes?: number;
    clock?: Clock;
  }
): Promise<IssuedSetupTokenResult> {
  const clock = input.clock ?? systemClock;
  const now = clock.now();
  const ttlMinutes = Math.max(5, Math.min(1440, input.ttlMinutes ?? 60));
  const issuedBy = input.issuedBy.trim().slice(0, 128) || "ops-cli";
  const rawSetupToken = generateOpaqueToken(32);
  const tokenHash = hashSecretToken(rawSetupToken);
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);

  const publicId = await db.transaction(async (tx) => {
    const existingAdmins = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.role, "admin"), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    if (existingAdmins.length > 0) {
      throw new IdentityError(
        "ALREADY_INITIALIZED",
        409,
        "系统已完成首位管理员初始化，禁止再次签发安装引导凭证"
      );
    }

    await tx
      .update(setupBootstrapTokens)
      .set({ consumedAt: now })
      .where(isNull(setupBootstrapTokens.consumedAt));

    return withPublicIdCollisionRetry(async (pid) => {
      await tx.insert(setupBootstrapTokens).values({
        publicId: pid,
        tokenHash,
        issuedBy,
        expiresAt,
        createdAt: now,
      });
      return pid;
    });
  });

  logger.info("Issued one-time setup bootstrap token", {
    publicId,
    issuedBy,
    expiresAt: expiresAt.toISOString(),
  });

  return {
    publicId,
    rawSetupToken,
    expiresAt: expiresAt.toISOString(),
    issuedBy,
  };
}

/**
 * 消费一次性初始化凭证，在事务内原子创建首位 Super Admin（TL7，允许本地管理员用户名登录）并立即作废凭证。
 */
export async function completeInitialAdminSetup(
  deps: {
    db: Database;
    redis: Redis;
    clock?: Clock;
  },
  input: CompleteInitialSetupInput
): Promise<AuthSessionResult> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ipKey = input.remoteIp?.trim() || "unknown";

  const ipLimit = await consumeRateLimit(deps.redis, `auth:setup:ip:${ipKey}`, {
    limit: 15,
    windowSeconds: 600,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "初始化尝试过于频繁，请稍后再试");
  }

  const rawToken = input.setupToken.trim();
  if (rawToken.length < 16) {
    throw new IdentityError("INVALID_SETUP_TOKEN", 401, "初始化一次性凭证无效或格式错误");
  }

  const { username, usernameLower } = assertValidUsername(input.username);
  if (!input.password || input.password.length < 10 || input.password.length > 128) {
    throw new IdentityError("INVALID_PASSWORD", 400, "超级管理员密码长度须为 10–128 位");
  }

  const passwordHash = await hashPassword(input.password);
  const tokenHash = hashSecretToken(rawToken);
  // 首位本地初始化管理员内部占位标识（受 `.invalid` 保留域隔离，绝不作为可外发收件邮箱）
  const internalAdminPlaceholderEmail = `${usernameLower}.bootstrap@admin.invalid`;

  const createdAccount = await deps.db.transaction(async (tx) => {
    const existingAdmins = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.role, "admin"), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    if (existingAdmins.length > 0) {
      throw new IdentityError(
        "ALREADY_INITIALIZED",
        409,
        "系统已完成初始化，请直接前往登录页使用管理员账号登录"
      );
    }

    const tokenRows = await tx
      .select()
      .from(setupBootstrapTokens)
      .where(eq(setupBootstrapTokens.tokenHash, tokenHash))
      .for("update")
      .limit(1);

    const tokenRow = tokenRows[0];
    if (!tokenRow || tokenRow.consumedAt !== null || tokenRow.expiresAt <= now) {
      throw new IdentityError(
        "INVALID_SETUP_TOKEN",
        401,
        "一次性初始化凭证无效、已被使用或已过期，请在服务器终端重新生成"
      );
    }

    const dupUser = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.usernameLower, usernameLower))
      .limit(1);
    if (dupUser.length > 0) {
      throw new IdentityError("USERNAME_TAKEN", 409, "该用户名已被占用，请更换管理员用户名");
    }

    const inserted = await withPublicIdCollisionRetry(async (publicId) => {
      const rows = await tx
        .insert(accounts)
        .values({
          publicId,
          username,
          usernameLower,
          email: internalAdminPlaceholderEmail,
          emailLower: internalAdminPlaceholderEmail,
          passwordHash,
          emailVerifiedAt: now,
          role: "admin",
          isBootstrapAdmin: true,
          locale: "zh-CN",
          timeZone: "UTC",
          trustLevel: 7,
          status: "active",
          createdAt: now,
          updatedAt: now,
        })
        .returning({
          id: accounts.id,
          publicId: accounts.publicId,
          username: accounts.username,
          role: accounts.role,
          trustLevel: accounts.trustLevel,
          status: accounts.status,
        });
      return rows[0]!;
    });

    await tx
      .update(setupBootstrapTokens)
      .set({
        consumedAt: now,
        consumedByAccountId: inserted.id,
      })
      .where(eq(setupBootstrapTokens.id, tokenRow.id));

    return inserted;
  });

  const session = await createStatefulSession(deps, {
    accountId: createdAccount.id,
    ipAddress: input.remoteIp,
    userAgent: input.userAgent,
  });

  logger.info("Completed initial Super Admin bootstrap setup", {
    accountPublicId: createdAccount.publicId,
    username: createdAccount.username,
  });

  return {
    user: {
      publicId: createdAccount.publicId,
      username: createdAccount.username,
      role: createdAccount.role,
      trustLevel: createdAccount.trustLevel,
      emailVerified: true,
      status: createdAccount.status,
    },
    sessionPublicId: session.sessionPublicId,
    rawToken: session.rawToken,
    expiresAt: session.expiresAt,
  };
}
