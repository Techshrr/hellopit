import crypto from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type Redis from "ioredis";
import type { MailAdapter, TurnstileAdapter } from "@/shared/adapters";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import { enqueueOutboxEvent } from "@/shared/outbox";
import type { EmailDispatchPort } from "@/shared/ports/email-dispatch";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  acquireCooldown,
  consumeRateLimit,
  generateOpaqueToken,
  hashPassword,
  hashSecretToken,
  verifyPassword,
} from "@/shared/security";
import { IdentityError } from "./errors";
import { assertEmailDomainAllowed } from "./email-allowlist-service";
import { dispatchIdentityTemplatedEmail } from "./email-helper";
import { consumeInviteCodeInTx, getRegistrationPolicy } from "./invite-service";
import { accounts, authTokens } from "./schema";
import {
  authenticateSessionToken,
  createStatefulSession,
  listActiveSessionsForAccount,
  revokeAllSessionsForAccount,
  revokeSessionByPublicId,
  revokeSessionByToken,
  type AuthenticatedContext,
  type PublicSessionUser,
  type SessionInfo,
} from "./session-store";
import {
  assertValidPassword,
  assertValidUsername,
  isValidUsername,
  normalizeAndValidateEmail,
} from "./validators";
import { isUsernameReserved } from "./username-guard";

const logger = createLogger("identity");

// 不可破解的虚拟 Argon2id 哈希：用于在邮箱不存在时平衡 verifyPassword 耗时，降低计时侧信道风险
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export interface IdentityDeps {
  db: Database;
  redis: Redis;
  mailAdapter: MailAdapter;
  turnstileAdapter: TurnstileAdapter;
  emailDispatchPort?: EmailDispatchPort;
  clock?: Clock;
  appUrl?: string;
  sessionTtlDays?: number;
  emailTokenTtlMinutes?: number;
  passwordResetTtlMinutes?: number;
}

export interface AuthSessionResult {
  user: PublicSessionUser;
  sessionPublicId: string;
  rawToken: string;
  expiresAt: Date;
}

export interface RegisterInput {
  email: string;
  username: string;
  password: string;
  turnstileToken: string;
  inviteCode?: string;
  emailVerificationCode?: string;
  remoteIp?: string;
  userAgent?: string | null;
}

const REG_CODE_TTL_SECONDS = 600;
const REG_CODE_MAX_ATTEMPTS = 5;

export async function requestRegistrationEmailCode(
  deps: IdentityDeps,
  input: {
    email: string;
    remoteIp?: string;
  }
): Promise<{ ok: true; cooldownSeconds: number; expiresInMinutes: number }> {
  const ipKey = input.remoteIp?.trim() || "unknown";
  const ipLimit = await consumeRateLimit(deps.redis, `auth:regcode:ip:${ipKey}`, {
    limit: 15,
    windowSeconds: 600,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "请求过于频繁，请稍后再试");
  }

  const { email, emailLower } = normalizeAndValidateEmail(input.email);
  await assertEmailDomainAllowed(deps, emailLower, { expectEmailAddress: true });

  const cooldown = await acquireCooldown(deps.redis, `auth:regcode:email:${emailLower}`, 60);
  if (!cooldown.acquired) {
    throw new IdentityError("MAIL_COOLDOWN", 429, "验证码发送过于频繁，请 60 秒后再试");
  }

  const existing = await deps.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.emailLower, emailLower), isNull(accounts.deletedAt)))
    .limit(1);

  // 为防邮箱存在性枚举，已存在账号静默返回成功但不下发验证码
  if (existing.length > 0) {
    return {
      ok: true,
      cooldownSeconds: 60,
      expiresInMinutes: Math.floor(REG_CODE_TTL_SECONDS / 60),
    };
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashSecretToken(`${emailLower}:${code}`);
  await deps.redis.set(`auth:regcode:hash:${emailLower}`, codeHash, "EX", REG_CODE_TTL_SECONDS);
  await deps.redis.set(`auth:regcode:tries:${emailLower}`, "0", "EX", REG_CODE_TTL_SECONDS);

  const expiresInMinutes = Math.floor(REG_CODE_TTL_SECONDS / 60);
  try {
    await deps.mailAdapter.send({
      to: email,
      subject: "HelloPit 注册邮箱验证码",
      text: [
        "您好，",
        `您正在注册 HelloPit 账户，本次邮箱验证码为：${code}`,
        `验证码 ${expiresInMinutes} 分钟内有效，请勿泄露给他人。`,
        "如非本人操作，请直接忽略此邮件。",
      ].join("\n\n"),
      html: `<div style="font-family:sans-serif;line-height:1.7;color:#111827"><p>您好，</p><p>您正在注册 HelloPit 账户，本次邮箱验证码为：</p><p style="font-size:24px;font-weight:700;letter-spacing:4px;color:#0f172a">${code}</p><p>验证码 ${expiresInMinutes} 分钟内有效，请勿泄露给他人。如非本人操作，请忽略此邮件。</p></div>`,
    });
  } catch (error) {
    logger.warn("Failed to deliver registration verification code email", {
      error: error instanceof Error ? error.message : String(error),
    });
    throw new IdentityError("MAIL_DELIVERY_FAILED", 502, "验证码邮件发送失败，请稍后重试");
  }

  return { ok: true, cooldownSeconds: 60, expiresInMinutes };
}

export interface LoginInput {
  email: string;
  password: string;
  remoteIp?: string;
  userAgent?: string | null;
}

function getAppUrl(deps: Pick<IdentityDeps, "appUrl">): string {
  return (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = (error as { code?: string; cause?: { code?: string } }).code ??
    (error as { cause?: { code?: string } }).cause?.code;
  return code === "23505";
}

function resolveUniqueViolationError(error: unknown): IdentityError | null {
  if (!isPgUniqueViolation(error)) {
    return null;
  }
  const constraint =
    (error as { constraint?: string; cause?: { constraint?: string } }).constraint ??
    (error as { cause?: { constraint?: string } }).cause?.constraint ??
    "";
  if (constraint.includes("username")) {
    return new IdentityError("USERNAME_TAKEN", 409, "该用户名已被占用或保留，请更换后重试");
  }
  if (constraint.includes("email")) {
    return new IdentityError(
      "REGISTRATION_CONFLICT",
      409,
      "无法使用当前邮箱完成注册，请尝试登录或找回密码"
    );
  }
  return null;
}

export async function registerWithEmail(
  deps: IdentityDeps,
  input: RegisterInput
): Promise<AuthSessionResult> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ipKey = input.remoteIp?.trim() || "unknown";

  const ipLimit = await consumeRateLimit(deps.redis, `auth:register:ip:${ipKey}`, {
    limit: 10,
    windowSeconds: 600,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "操作过于频繁，请稍后再试");
  }

  const turnstileRes = await deps.turnstileAdapter.verifyToken({
    token: input.turnstileToken,
    remoteIp: input.remoteIp,
  });
  if (!turnstileRes.success) {
    throw new IdentityError("TURNSTILE_FAILED", 400, "人机验证未通过，请刷新后重试");
  }

  const { username, usernameLower } = assertValidUsername(input.username);
  const { email, emailLower } = normalizeAndValidateEmail(input.email);
  await assertEmailDomainAllowed(deps, emailLower, { expectEmailAddress: true });
  const password = assertValidPassword(input.password);

  const regPolicy = await getRegistrationPolicy(deps.db);
  if (regPolicy.mode === "invite_only" && !input.inviteCode?.trim()) {
    throw new IdentityError(
      "INVITE_CODE_REQUIRED",
      403,
      "当前站点已开启仅邀请码注册，请提供有效邀请码"
    );
  }

  const providedCode = input.emailVerificationCode?.trim();
  if (providedCode) {
    const hashKey = `auth:regcode:hash:${emailLower}`;
    const triesKey = `auth:regcode:tries:${emailLower}`;
    const storedHash = await deps.redis.get(hashKey);
    if (!storedHash) {
      throw new IdentityError(
        "INVALID_VERIFICATION_CODE",
        400,
        "邮箱验证码无效或已过期，请重新发送"
      );
    }

    const attempts = await deps.redis.incr(triesKey);
    if (attempts > REG_CODE_MAX_ATTEMPTS) {
      await deps.redis.del(hashKey, triesKey);
      throw new IdentityError(
        "INVALID_VERIFICATION_CODE",
        429,
        "验证码错误次数过多，请重新获取验证码"
      );
    }

    const actualHash = hashSecretToken(`${emailLower}:${providedCode}`);
    const aBuf = Buffer.from(storedHash, "utf8");
    const bBuf = Buffer.from(actualHash, "utf8");
    const matched =
      aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
    if (!matched) {
      throw new IdentityError(
        "INVALID_VERIFICATION_CODE",
        400,
        "邮箱验证码错误，请检查后重试"
      );
    }
  } else {
    const emailCooldown = await acquireCooldown(deps.redis, `auth:register:email:${emailLower}`, 60);
    if (!emailCooldown.acquired) {
      throw new IdentityError("MAIL_COOLDOWN", 429, "请求过于频繁，请稍后再试");
    }
  }

  const passwordHash = await hashPassword(password);
  const verifyTtlMin = deps.emailTokenTtlMinutes ?? 60;
  const verifyExpiresAt = new Date(now.getTime() + verifyTtlMin * 60 * 1000);
  const rawVerifyToken = generateOpaqueToken(32);
  const verifyTokenHash = hashSecretToken(rawVerifyToken);
  const verifiedByCode = Boolean(providedCode);

  let createdAccount: {
    id: number;
    publicId: string;
    username: string;
    role: string;
    trustLevel: number;
    status: string;
  };

  try {
    createdAccount = await withPublicIdCollisionRetry(async (publicId) => {
      return deps.db.transaction(async (tx) => {
        if (await isUsernameReserved(tx, usernameLower)) {
          throw new IdentityError("USERNAME_TAKEN", 409, "该用户名已被占用或保留，请更换后重试");
        }

        const existingEmail = await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.emailLower, emailLower), isNull(accounts.deletedAt)))
          .limit(1);

        if (existingEmail.length > 0) {
          throw new IdentityError(
            "REGISTRATION_CONFLICT",
            409,
            "无法使用当前邮箱完成注册，请尝试登录或找回密码"
          );
        }

        const inserted = await tx
          .insert(accounts)
          .values({
            publicId,
            username,
            usernameLower,
            email,
            emailLower,
            passwordHash,
            emailVerifiedAt: verifiedByCode ? now : null,
            role: "member",
            trustLevel: 0,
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

        const account = inserted[0]!;

        if (regPolicy.mode === "invite_only") {
          await consumeInviteCodeInTx(tx, {
            rawCode: input.inviteCode ?? "",
            accountId: account.id,
            now,
          });
        }

        if (!verifiedByCode) {
          await tx.insert(authTokens).values({
            accountId: account.id,
            purpose: "email_verification",
            tokenHash: verifyTokenHash,
            targetEmail: emailLower,
            expiresAt: verifyExpiresAt,
            createdAt: now,
          });
        }

        return account;
      });
    });
  } catch (error) {
    if (error instanceof IdentityError) {
      throw error;
    }
    const mapped = resolveUniqueViolationError(error);
    if (mapped) {
      throw mapped;
    }
    throw error;
  }

  if (verifiedByCode) {
    await deps.redis.del(`auth:regcode:hash:${emailLower}`, `auth:regcode:tries:${emailLower}`);
  } else {
    const verifyUrl = `${getAppUrl(deps)}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
    try {
      await dispatchIdentityTemplatedEmail(deps, {
        eventType: "identity.email_verification.requested.v1",
        to: email,
        recipientAccountId: createdAccount.id,
        accountPublicId: createdAccount.publicId,
        idempotencyKey: `verify-${createdAccount.publicId}-${verifyTokenHash.slice(0, 12)}`,
        variables: {
          username: createdAccount.username,
          verifyUrl,
          expiresInMinutes: verifyTtlMin,
        },
      });
    } catch (error) {
      logger.warn("Failed to deliver initial verification email during registration", {
        accountPublicId: createdAccount.publicId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const session = await createStatefulSession(deps, {
    accountId: createdAccount.id,
    ipAddress: input.remoteIp,
    userAgent: input.userAgent,
  });

  return {
    user: {
      publicId: createdAccount.publicId,
      username: createdAccount.username,
      role: createdAccount.role,
      trustLevel: createdAccount.trustLevel,
      emailVerified: verifiedByCode,
      status: createdAccount.status,
    },
    sessionPublicId: session.sessionPublicId,
    rawToken: session.rawToken,
    expiresAt: session.expiresAt,
  };
}

export async function loginWithPassword(
  deps: IdentityDeps,
  input: LoginInput
): Promise<AuthSessionResult> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ipKey = input.remoteIp?.trim() || "unknown";

  const ipLimit = await consumeRateLimit(deps.redis, `auth:login:ip:${ipKey}`, {
    limit: 20,
    windowSeconds: 300,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "登录尝试过于频繁，请稍后再试");
  }

  const trimmedIdentifier = input.email.trim();
  if (!trimmedIdentifier || !input.password) {
    throw new IdentityError("INVALID_CREDENTIALS", 401, "账号或密码错误");
  }

  let account:
    | {
        id: number;
        publicId: string;
        username: string;
        passwordHash: string | null;
        emailVerifiedAt: Date | null;
        role: string;
        trustLevel: number;
        manualTrustLevelOverride: number | null;
        status: string;
        bannedUntil: Date | null;
        deletedAt: Date | null;
      }
    | undefined;

  if (trimmedIdentifier.includes("@")) {
    const emailLower = normalizeAndValidateEmail(trimmedIdentifier).emailLower;
    await assertEmailDomainAllowed(deps, emailLower, { expectEmailAddress: true });

    const emailLimit = await consumeRateLimit(deps.redis, `auth:login:email:${emailLower}`, {
      limit: 10,
      windowSeconds: 300,
    });
    if (!emailLimit.allowed) {
      throw new IdentityError("RATE_LIMITED", 429, "登录尝试过于频繁，请稍后再试");
    }

    const rows = await deps.db
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        passwordHash: accounts.passwordHash,
        emailVerifiedAt: accounts.emailVerifiedAt,
        role: accounts.role,
        trustLevel: accounts.trustLevel,
        manualTrustLevelOverride: accounts.manualTrustLevelOverride,
        status: accounts.status,
        bannedUntil: accounts.bannedUntil,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(and(eq(accounts.emailLower, emailLower), isNull(accounts.deletedAt)))
      .limit(1);

    account = rows[0];
  } else {
    // 管理员本地用户名登录通道：仅允许已存在的活跃 Admin 角色通过用户名+密码进入后台完成白名单/初始化配置；
    // 严禁任何普通 Member 或 Moderator 通过用户名绕过中央邮箱域名白名单，且统一返回相同 401 防枚举。
    const usernameLower = trimmedIdentifier.toLowerCase();
    const adminLoginLimit = await consumeRateLimit(
      deps.redis,
      `auth:login:admin_username:${usernameLower}`,
      {
        limit: 10,
        windowSeconds: 300,
      }
    );
    if (!adminLoginLimit.allowed) {
      throw new IdentityError("RATE_LIMITED", 429, "登录尝试过于频繁，请稍后再试");
    }

    if (isValidUsername(trimmedIdentifier)) {
      const rows = await deps.db
        .select({
          id: accounts.id,
          publicId: accounts.publicId,
          username: accounts.username,
          passwordHash: accounts.passwordHash,
          emailVerifiedAt: accounts.emailVerifiedAt,
          role: accounts.role,
          trustLevel: accounts.trustLevel,
          manualTrustLevelOverride: accounts.manualTrustLevelOverride,
          status: accounts.status,
          bannedUntil: accounts.bannedUntil,
          deletedAt: accounts.deletedAt,
        })
        .from(accounts)
        .where(
          and(
            eq(accounts.usernameLower, usernameLower),
            eq(accounts.role, "admin"),
            isNull(accounts.deletedAt)
          )
        )
        .limit(1);
      account = rows[0];
    }
  }
  if (!account || !account.passwordHash) {
    await verifyPassword(input.password, DUMMY_PASSWORD_HASH).catch(() => false);
    throw new IdentityError("INVALID_CREDENTIALS", 401, "邮箱或密码错误");
  }

  const passwordValid = await verifyPassword(input.password, account.passwordHash);
  if (!passwordValid) {
    throw new IdentityError("INVALID_CREDENTIALS", 401, "邮箱或密码错误");
  }

  if (
    account.status === "banned" &&
    (!account.bannedUntil || account.bannedUntil > now)
  ) {
    throw new IdentityError("ACCOUNT_BANNED", 403, "您的账户已被封禁，暂无法登录");
  }

  const session = await createStatefulSession(deps, {
    accountId: account.id,
    ipAddress: input.remoteIp,
    userAgent: input.userAgent,
  });

  return {
    user: {
      publicId: account.publicId,
      username: account.username,
      role: account.role,
      trustLevel: account.manualTrustLevelOverride ?? account.trustLevel,
      emailVerified: account.emailVerifiedAt !== null,
      status: account.status,
    },
    sessionPublicId: session.sessionPublicId,
    rawToken: session.rawToken,
    expiresAt: session.expiresAt,
  };
}

export async function logoutSession(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  rawToken: string
): Promise<boolean> {
  return revokeSessionByToken(deps, rawToken);
}

export async function getSessionContext(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  rawToken: string | undefined | null
): Promise<AuthenticatedContext | null> {
  if (!rawToken) {
    return null;
  }
  return authenticateSessionToken(deps, rawToken);
}

export async function listActiveSessions(
  deps: Pick<IdentityDeps, "db" | "clock">,
  accountId: number,
  currentTokenHash: string
): Promise<SessionInfo[]> {
  return listActiveSessionsForAccount(deps.db, accountId, currentTokenHash, deps.clock);
}

export async function revokeSingleSession(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  input: { accountId: number; sessionPublicId: string }
): Promise<boolean> {
  return revokeSessionByPublicId(deps, input);
}

export async function revokeOtherSessions(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  input: { accountId: number; exceptTokenHash?: string }
): Promise<number> {
  return revokeAllSessionsForAccount(deps, input.accountId, input.exceptTokenHash);
}

export async function requestPasswordReset(
  deps: IdentityDeps,
  input: { email: string; remoteIp?: string }
): Promise<{ accepted: true; message: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ipKey = input.remoteIp?.trim() || "unknown";

  const ipLimit = await consumeRateLimit(deps.redis, `auth:pwreset:ip:${ipKey}`, {
    limit: 10,
    windowSeconds: 600,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "操作过于频繁，请稍后再试");
  }

  const neutralResponse = {
    accepted: true as const,
    message: "如果该邮箱已完成注册与验证，重置密码邮件已发送至您的邮箱。",
  };

  let email: string;
  let emailLower: string;
  try {
    ({ email, emailLower } = normalizeAndValidateEmail(input.email));
  } catch {
    return neutralResponse;
  }

  // 防枚举：先校验中央邮箱白名单，非白名单统一拒之而不泄露是否已注册
  await assertEmailDomainAllowed(deps, emailLower, { expectEmailAddress: true });

  const cooldown = await acquireCooldown(deps.redis, `auth:pwreset:email:${emailLower}`, 60);
  if (!cooldown.acquired) {
    throw new IdentityError("MAIL_COOLDOWN", 429, "请求过于频繁，请稍后再试");
  }

  const rows = await deps.db
    .select({
      id: accounts.id,
      publicId: accounts.publicId,
      username: accounts.username,
      locale: accounts.locale,
      timeZone: accounts.timeZone,
      emailVerifiedAt: accounts.emailVerifiedAt,
      status: accounts.status,
      deletedAt: accounts.deletedAt,
    })
    .from(accounts)
    .where(and(eq(accounts.emailLower, emailLower), isNull(accounts.deletedAt)))
    .limit(1);

  const account = rows[0];
  if (!account || account.emailVerifiedAt === null || account.status === "banned") {
    // 防邮箱枚举：无论账号是否存在或是否通过邮箱验证，均返回统一中性响应
    return neutralResponse;
  }

  const resetTtlMin = deps.passwordResetTtlMinutes ?? 30;
  const expiresAt = new Date(now.getTime() + resetTtlMin * 60 * 1000);
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashSecretToken(rawToken);

  await deps.db.transaction(async (tx) => {
    await tx
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.accountId, account.id),
          eq(authTokens.purpose, "password_reset"),
          isNull(authTokens.consumedAt)
        )
      );

    await tx.insert(authTokens).values({
      accountId: account.id,
      purpose: "password_reset",
      tokenHash,
      targetEmail: emailLower,
      expiresAt,
      createdAt: now,
    });
  });

  const resetUrl = `${getAppUrl(deps)}/reset-password?token=${encodeURIComponent(rawToken)}`;
  try {
    await dispatchIdentityTemplatedEmail(deps, {
      eventType: "identity.password_reset.requested.v1",
      to: email,
      locale: account.locale,
      timeZone: account.timeZone,
      recipientAccountId: account.id,
      accountPublicId: account.publicId,
      idempotencyKey: `pwreset-${account.publicId}-${tokenHash.slice(0, 12)}`,
      variables: {
        username: account.username,
        resetUrl,
        expiresInMinutes: resetTtlMin,
      },
    });
  } catch (error) {
    // 路径 A 直发失败时作废旧哈希，保障冷却后重新签发全新高熵 Token（绝不复用明文）
    await deps.db
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "password_reset"),
          isNull(authTokens.consumedAt)
        )
      )
      .catch(() => undefined);
    throw error;
  }

  return neutralResponse;
}

export async function confirmPasswordReset(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock" | "appUrl">,
  input: { token: string; newPassword: string }
): Promise<{ accountPublicId: string; revokedSessions: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  if (!input.token || input.token.trim().length < 16) {
    throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "重置令牌无效或已过期");
  }

  const newPassword = assertValidPassword(input.newPassword);
  const newPasswordHash = await hashPassword(newPassword);
  const tokenHash = hashSecretToken(input.token.trim());

  const accountInfo = await deps.db.transaction(async (tx) => {
    const tokenLookup = await tx
      .select({
        accountId: authTokens.accountId,
        targetEmail: authTokens.targetEmail,
      })
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "password_reset"),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now)
        )
      )
      .limit(1);

    const preview = tokenLookup[0];
    if (!preview) {
      throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "重置链接无效、已过期或已被使用");
    }
    if (preview.targetEmail) {
      await assertEmailDomainAllowed(
        { db: deps.db, redis: deps.redis, clock: deps.clock },
        preview.targetEmail,
        { expectEmailAddress: true }
      );
    }

    const consumed = await tx
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "password_reset"),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now)
        )
      )
      .returning({ accountId: authTokens.accountId });

    const tokenRow = consumed[0];
    if (!tokenRow) {
      throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "重置链接无效、已过期或已被使用");
    }

    const updatedAccounts = await tx
      .update(accounts)
      .set({
        passwordHash: newPasswordHash,
        updatedAt: now,
      })
      .where(and(eq(accounts.id, tokenRow.accountId), isNull(accounts.deletedAt)))
      .returning({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        emailLower: accounts.emailLower,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
      });

    const account = updatedAccounts[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
    }
    if (!account.emailLower) {
      throw new IdentityError("NO_EMAIL_BOUND", 400, "当前账户未绑定可用邮箱");
    }
    await assertEmailDomainAllowed(
      { db: deps.db, redis: deps.redis, clock: deps.clock },
      account.emailLower,
      { expectEmailAddress: true }
    );

    // 同步清理同一账户其他未消费的重置令牌
    await tx
      .update(authTokens)
      .set({ consumedAt: sql`COALESCE(${authTokens.consumedAt}, ${now})` })
      .where(
        and(
          eq(authTokens.accountId, account.id),
          eq(authTokens.purpose, "password_reset"),
          isNull(authTokens.consumedAt)
        )
      );

    await enqueueOutboxEvent(tx, {
      eventType: "identity.password.changed.v1",
      idempotencyKey: `pw-changed:${account.publicId}:${now.getTime()}`,
      payload: {
        eventType: "identity.password.changed.v1",
        to: account.emailLower,
        recipientAccountId: account.id,
        locale: account.locale,
        timeZone: account.timeZone,
        variables: {
          username: account.username,
          changedAtFormatted: now.toISOString(),
          settingsSecurityUrl: `${getAppUrl(deps)}/settings`,
        },
      },
      clock,
    });

    return account;
  });

  const revokedSessions = await revokeAllSessionsForAccount(deps, accountInfo.id);

  return {
    accountPublicId: accountInfo.publicId,
    revokedSessions,
  };
}

export type ViewerAccess =
  | { state: "anonymous" }
  | { state: "unverified"; auth: AuthenticatedContext }
  | { state: "verified"; auth: AuthenticatedContext };

/**
 * 解析访问者三态权限（匿名访客 / 已注册但未验证邮箱 / 已验证正式 Member）。
 * 公开内容页仅在 state === "verified" 时展现已登录态，未验证账户严格降级为匿名访客视图。
 */
export async function resolveViewerAccess(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  rawToken: string | undefined | null
): Promise<ViewerAccess> {
  const auth = await getSessionContext(deps, rawToken);
  if (!auth) {
    return { state: "anonymous" };
  }
  if (!auth.user.emailVerified) {
    return { state: "unverified", auth };
  }
  return { state: "verified", auth };
}

/**
 * 以 POST 确认提交一次性邮箱验证令牌（严禁通过 GET 请求调用以防邮件安全网关预抓取消耗）。
 */
export async function verifyEmailWithToken(
  deps: Pick<IdentityDeps, "db" | "clock"> & { redis?: IdentityDeps["redis"] },
  input: { token: string }
): Promise<{ user: PublicSessionUser }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const rawToken = input.token?.trim();

  if (!rawToken || rawToken.length < 16) {
    throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "验证链接无效、已过期或已被使用");
  }

  const tokenHash = hashSecretToken(rawToken);

  const verifiedUser = await deps.db.transaction(async (tx) => {
    const lookup = await tx
      .select({
        accountId: authTokens.accountId,
        targetEmail: authTokens.targetEmail,
      })
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "email_verification"),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now)
        )
      )
      .limit(1);

    const preview = lookup[0];
    if (!preview) {
      throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "验证链接无效、已过期或已被使用");
    }
    if (preview.targetEmail) {
      await assertEmailDomainAllowed(
        { db: deps.db, redis: deps.redis, clock: deps.clock },
        preview.targetEmail,
        { expectEmailAddress: true }
      );
    }

    const consumed = await tx
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "email_verification"),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now)
        )
      )
      .returning({
        accountId: authTokens.accountId,
        targetEmail: authTokens.targetEmail,
      });

    const tokenRow = consumed[0];
    if (!tokenRow) {
      throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "验证链接无效、已过期或已被使用");
    }

    const accountRows = await tx
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        emailLower: accounts.emailLower,
        emailVerifiedAt: accounts.emailVerifiedAt,
        role: accounts.role,
        trustLevel: accounts.trustLevel,
        manualTrustLevelOverride: accounts.manualTrustLevelOverride,
        status: accounts.status,
        bannedUntil: accounts.bannedUntil,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(and(eq(accounts.id, tokenRow.accountId), isNull(accounts.deletedAt)))
      .limit(1);

    const account = accountRows[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
    }
    if (
      account.status === "banned" &&
      (!account.bannedUntil || account.bannedUntil > now)
    ) {
      throw new IdentityError("ACCOUNT_BANNED", 403, "您的账户已被封禁，暂无法激活");
    }
    if (!account.emailLower) {
      throw new IdentityError("NO_EMAIL_BOUND", 400, "当前账户未绑定可用邮箱");
    }
    await assertEmailDomainAllowed(
      { db: deps.db, redis: deps.redis, clock: deps.clock },
      account.emailLower,
      { expectEmailAddress: true }
    );
    if (tokenRow.targetEmail && account.emailLower !== tokenRow.targetEmail) {
      throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "验证链接与当前绑定邮箱不匹配");
    }

    const updated = await tx
      .update(accounts)
      .set({
        emailVerifiedAt: sql`COALESCE(${accounts.emailVerifiedAt}, ${now})`,
        updatedAt: now,
      })
      .where(eq(accounts.id, account.id))
      .returning({
        publicId: accounts.publicId,
        username: accounts.username,
        role: accounts.role,
        trustLevel: accounts.trustLevel,
        manualTrustLevelOverride: accounts.manualTrustLevelOverride,
        emailVerifiedAt: accounts.emailVerifiedAt,
        status: accounts.status,
      });

    const updatedRow = updated[0]!;

    await tx
      .update(authTokens)
      .set({ consumedAt: sql`COALESCE(${authTokens.consumedAt}, ${now})` })
      .where(
        and(
          eq(authTokens.accountId, account.id),
          eq(authTokens.purpose, "email_verification"),
          isNull(authTokens.consumedAt)
        )
      );

    return {
      publicId: updatedRow.publicId,
      username: updatedRow.username,
      role: updatedRow.role,
      trustLevel: updatedRow.manualTrustLevelOverride ?? updatedRow.trustLevel,
      emailVerified: updatedRow.emailVerifiedAt !== null,
      status: updatedRow.status,
    } satisfies PublicSessionUser;
  });

  return { user: verifiedUser };
}

/**
 * 为尚未完成邮箱验证的登录账户重发验证邮件（带限流与冷却，并作废旧的未消费验证令牌）。
 */
export async function resendVerificationEmail(
  deps: IdentityDeps,
  input: { accountId: number; remoteIp?: string }
): Promise<{ sent: true; message: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ipKey = input.remoteIp?.trim() || "unknown";

  const ipLimit = await consumeRateLimit(deps.redis, `auth:resend-verify:ip:${ipKey}`, {
    limit: 10,
    windowSeconds: 600,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "操作过于频繁，请稍后再试");
  }

  const cooldown = await acquireCooldown(
    deps.redis,
    `auth:resend-verify:acct:${input.accountId}`,
    60
  );
  if (!cooldown.acquired) {
    throw new IdentityError("MAIL_COOLDOWN", 429, "发送过于频繁，请等待 60 秒后重试");
  }

  const rows = await deps.db
    .select({
      id: accounts.id,
      publicId: accounts.publicId,
      username: accounts.username,
      email: accounts.email,
      emailLower: accounts.emailLower,
      locale: accounts.locale,
      timeZone: accounts.timeZone,
      emailVerifiedAt: accounts.emailVerifiedAt,
      status: accounts.status,
      deletedAt: accounts.deletedAt,
    })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
    .limit(1);

  const account = rows[0];
  if (!account) {
    throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
  }
  if (account.emailVerifiedAt !== null) {
    throw new IdentityError("ALREADY_VERIFIED", 409, "您的邮箱已完成验证，无需重复发送");
  }
  if (!account.email || !account.emailLower) {
    throw new IdentityError("NO_EMAIL_BOUND", 400, "当前账户未绑定可用邮箱");
  }
  await assertEmailDomainAllowed(deps, account.emailLower, {
    expectEmailAddress: true,
  });

  const verifyTtlMin = deps.emailTokenTtlMinutes ?? 60;
  const expiresAt = new Date(now.getTime() + verifyTtlMin * 60 * 1000);
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashSecretToken(rawToken);

  await deps.db.transaction(async (tx) => {
    await tx
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.accountId, account.id),
          eq(authTokens.purpose, "email_verification"),
          isNull(authTokens.consumedAt)
        )
      );

    await tx.insert(authTokens).values({
      accountId: account.id,
      purpose: "email_verification",
      tokenHash,
      targetEmail: account.emailLower,
      expiresAt,
      createdAt: now,
    });
  });

  const verifyUrl = `${getAppUrl(deps)}/verify-email?token=${encodeURIComponent(rawToken)}`;
  try {
    await dispatchIdentityTemplatedEmail(deps, {
      eventType: "identity.email_verification.requested.v1",
      to: account.email,
      locale: account.locale,
      timeZone: account.timeZone,
      recipientAccountId: account.id,
      accountPublicId: account.publicId,
      idempotencyKey: `resend-verify-${account.publicId}-${tokenHash.slice(0, 12)}`,
      variables: {
        username: account.username,
        verifyUrl,
        expiresInMinutes: verifyTtlMin,
      },
    });
  } catch (error) {
    // 路径 A 发送失败时作废当前未消费哈希，确保下一次允许重新签发
    await deps.db
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "email_verification"),
          isNull(authTokens.consumedAt)
        )
      )
      .catch(() => undefined);
    throw error;
  }

  return {
    sent: true,
    message: "验证邮件已重新发送，请注意查收",
  };
}
