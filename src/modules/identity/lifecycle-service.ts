import { and, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { systemClock } from "@/shared/clock";
import { getValidatedV1Defaults } from "@/shared/config/v1-defaults";
import type { Database } from "@/shared/db";
import { enqueueOutboxEvent } from "@/shared/outbox";
import {
  acquireCooldown,
  consumeRateLimit,
  generateOpaqueToken,
  hashSecretToken,
} from "@/shared/security";
import { assertEmailDomainAllowed, isEmailDomainAllowed } from "./email-allowlist-service";
import {
  dispatchIdentityTemplatedEmail,
  maskEmailForSecurityAlert,
} from "./email-helper";
import { IdentityError } from "./errors";
import { isSessionReauthenticated } from "./oauth-service";
import { accountAvatars, accounts, authTokens, oauthIdentities, usernameAliases } from "./schema";
import type { IdentityDeps } from "./service";
import { revokeAllSessionsForAccount } from "./session-store";
import { isUsernameReserved } from "./username-guard";
import { assertValidUsername, normalizeAndValidateEmail } from "./validators";

export type PublicProfileResolution =
  | {
      kind: "active";
      accountId: number;
      profile: {
        publicId: string;
        username: string;
        bio: string | null;
        avatarUrl: string | null;
        role: string;
        trustLevel: number;
        status: string;
        createdAt: string;
      };
    }
  | {
      kind: "alias_redirect";
      canonicalUsername: string;
    }
  | {
      kind: "deleted";
      profile: {
        publicId: string;
        displayName: string;
        status: "deleted";
      };
    }
  | { kind: "not_found" };

export interface ResolvedMention {
  accountId: number;
  publicId: string;
  username: string;
}

export interface PublicAuthorSummary {
  accountId: number;
  publicId: string;
  username: string | null;
  displayName: string;
  avatarUrl?: string | null;
  trustLevel: number;
  deleted: boolean;
  banned: boolean;
}

/**
 * 批量读取公开作者摘要（单次查询消除列表 N+1，已注销账号匿名化返回，封禁账号保留封禁标识）。
 */
export async function getPublicAuthorsByIds(
  db: Database,
  accountIds: number[]
): Promise<Map<number, PublicAuthorSummary>> {
  const uniqueIds = Array.from(
    new Set(accountIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  const map = new Map<number, PublicAuthorSummary>();
  if (uniqueIds.length === 0) {
    return map;
  }

  const rows = await db
    .select({
      id: accounts.id,
      publicId: accounts.publicId,
      username: accounts.username,
      avatarUrl: accounts.avatarUrl,
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      status: accounts.status,
      deletedAt: accounts.deletedAt,
    })
    .from(accounts)
    .where(inArray(accounts.id, uniqueIds));

  for (const row of rows) {
    const deleted = row.deletedAt !== null || row.status === "deleted";
    const banned = !deleted && row.status === "banned";
    map.set(row.id, {
      accountId: row.id,
      publicId: row.publicId,
      username: deleted ? null : row.username,
      displayName: deleted ? "已注销用户" : row.username,
      avatarUrl: deleted ? null : (row.avatarUrl ?? null),
      trustLevel: row.manualTrustLevelOverride ?? row.trustLevel,
      deleted,
      banned,
    });
  }

  return map;
}

/**
 * 第一阶段：发起更换绑定邮箱请求（必须先通过身份重验证，仅写入 pending_email，不破坏当前邮箱与登录态）。
 */
export async function requestEmailChange(
  deps: IdentityDeps,
  input: {
    accountId: number;
    sessionPublicId: string;
    newEmail: string;
    remoteIp?: string;
  }
): Promise<{ sent: true; pendingEmail: string; message: string }> {
  const reauthed = await isSessionReauthenticated(deps, input.sessionPublicId);
  if (!reauthed) {
    throw new IdentityError("REAUTH_REQUIRED", 403, "更换绑定邮箱前请先完成身份重新验证");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ipKey = input.remoteIp?.trim() || "unknown";

  const ipLimit = await consumeRateLimit(deps.redis, `auth:email-change:ip:${ipKey}`, {
    limit: 10,
    windowSeconds: 600,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "操作过于频繁，请稍后再试");
  }

  const { email: newEmail, emailLower: newEmailLower } = normalizeAndValidateEmail(
    input.newEmail
  );
  await assertEmailDomainAllowed(deps, newEmailLower, { expectEmailAddress: true });

  const cooldown = await acquireCooldown(
    deps.redis,
    `auth:email-change:acct:${input.accountId}`,
    60
  );
  if (!cooldown.acquired) {
    throw new IdentityError("MAIL_COOLDOWN", 429, "发送过于频繁，请等待 60 秒后重试");
  }

  const verifyTtlMin = deps.emailTokenTtlMinutes ?? 60;
  const expiresAt = new Date(now.getTime() + verifyTtlMin * 60 * 1000);
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashSecretToken(rawToken);

  const appUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");

  const acctInfo = await deps.db.transaction(async (tx) => {
    const locked = await tx
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        emailLower: accounts.emailLower,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    const account = locked[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
    }

    if (account.emailLower === newEmailLower) {
      throw new IdentityError("SAME_EMAIL", 400, "新邮箱不能与当前绑定邮箱相同");
    }

    const emailInUse = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.emailLower, newEmailLower),
          isNull(accounts.deletedAt),
          ne(accounts.id, account.id)
        )
      )
      .limit(1);

    if (emailInUse.length > 0) {
      throw new IdentityError("EMAIL_TAKEN", 409, "该邮箱已被其他账户使用");
    }

    await tx
      .update(accounts)
      .set({
        pendingEmail: newEmail,
        updatedAt: now,
      })
      .where(eq(accounts.id, account.id));

    await tx
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.accountId, account.id),
          eq(authTokens.purpose, "email_change"),
          isNull(authTokens.consumedAt)
        )
      );

    await tx.insert(authTokens).values({
      accountId: account.id,
      purpose: "email_change",
      tokenHash,
      targetEmail: newEmailLower,
      expiresAt,
      createdAt: now,
    });

    if (
      account.emailLower &&
      (await isEmailDomainAllowed(
        { db: deps.db, redis: deps.redis, clock },
        account.emailLower,
        { expectEmailAddress: true }
      ))
    ) {
      await enqueueOutboxEvent(tx, {
        eventType: "identity.email_change.alert.v1",
        idempotencyKey: `email-change-alert:${account.publicId}:${tokenHash.slice(0, 12)}`,
        payload: {
          eventType: "identity.email_change.alert.v1",
          to: account.emailLower,
          recipientAccountId: account.id,
          locale: account.locale,
          timeZone: account.timeZone,
          variables: {
            username: account.username,
            pendingEmailMasked: maskEmailForSecurityAlert(newEmail),
            requestedAtFormatted: now.toISOString(),
            securityUrl: `${appUrl}/settings`,
          },
        },
        clock,
      });
    }

    return account;
  });

  const confirmUrl = `${appUrl}/verify-email-change?token=${encodeURIComponent(rawToken)}`;

  try {
    await dispatchIdentityTemplatedEmail(deps, {
      eventType: "identity.email_change.requested.v1",
      to: newEmail,
      locale: acctInfo.locale,
      timeZone: acctInfo.timeZone,
      recipientAccountId: acctInfo.id,
      accountPublicId: acctInfo.publicId,
      idempotencyKey: `email-change-${acctInfo.publicId}-${tokenHash.slice(0, 12)}`,
      variables: {
        username: acctInfo.username,
        newEmail,
        confirmUrl,
        expiresInMinutes: verifyTtlMin,
      },
    });
  } catch (error) {
    await deps.db
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "email_change"),
          isNull(authTokens.consumedAt)
        )
      )
      .catch(() => undefined);
    throw error;
  }

  return {
    sent: true,
    pendingEmail: newEmail,
    message: "验证邮件已发送至新邮箱；验证完成前原邮箱与当前会话保持有效。",
  };
}

/**
 * 第二阶段：通过 POST 确认一次性换绑 Token，原子切换主邮箱并清除 pending_email。
 */
export async function confirmEmailChange(
  deps: Pick<IdentityDeps, "db" | "clock" | "appUrl"> & { redis?: IdentityDeps["redis"] },
  input: { token: string }
): Promise<{ email: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const rawToken = input.token?.trim();

  if (!rawToken || rawToken.length < 16) {
    throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "换绑链接无效、已过期或已被使用");
  }

  const tokenHash = hashSecretToken(rawToken);

  return deps.db.transaction(async (tx) => {
    const lookup = await tx
      .select({
        accountId: authTokens.accountId,
        targetEmail: authTokens.targetEmail,
      })
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "email_change"),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now)
        )
      )
      .limit(1);

    const preview = lookup[0];
    if (!preview || !preview.targetEmail) {
      throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "换绑链接无效、已过期或已被使用");
    }
    await assertEmailDomainAllowed(
      { db: deps.db, redis: deps.redis, clock: deps.clock },
      preview.targetEmail,
      { expectEmailAddress: true }
    );

    const consumed = await tx
      .update(authTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.purpose, "email_change"),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now)
        )
      )
      .returning({
        accountId: authTokens.accountId,
        targetEmail: authTokens.targetEmail,
      });

    const tokenRow = consumed[0];
    if (!tokenRow || !tokenRow.targetEmail) {
      throw new IdentityError("INVALID_OR_EXPIRED_TOKEN", 400, "换绑链接无效、已过期或已被使用");
    }

    const locked = await tx
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
        pendingEmail: accounts.pendingEmail,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(and(eq(accounts.id, tokenRow.accountId), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    const account = locked[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
    }

    if (
      !account.pendingEmail ||
      account.pendingEmail.toLowerCase() !== tokenRow.targetEmail
    ) {
      throw new IdentityError(
        "INVALID_OR_EXPIRED_TOKEN",
        400,
        "该换绑申请已被新请求覆盖或取消"
      );
    }

    const collision = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.emailLower, tokenRow.targetEmail),
          isNull(accounts.deletedAt),
          ne(accounts.id, account.id)
        )
      )
      .limit(1);

    if (collision.length > 0) {
      throw new IdentityError("EMAIL_TAKEN", 409, "新邮箱已被其他账户占用");
    }

    await tx
      .update(accounts)
      .set({
        email: account.pendingEmail,
        emailLower: tokenRow.targetEmail,
        pendingEmail: null,
        emailVerifiedAt: now,
        updatedAt: now,
      })
      .where(eq(accounts.id, account.id));

    await tx
      .update(authTokens)
      .set({ consumedAt: sql`COALESCE(${authTokens.consumedAt}, ${now})` })
      .where(
        and(
          eq(authTokens.accountId, account.id),
          eq(authTokens.purpose, "email_change"),
          isNull(authTokens.consumedAt)
        )
      );

    const appUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
    await enqueueOutboxEvent(tx, {
      eventType: "identity.email_change.completed.v1",
      idempotencyKey: `email-change-done:${account.publicId}:${now.getTime()}`,
      payload: {
        eventType: "identity.email_change.completed.v1",
        to: account.pendingEmail,
        recipientAccountId: account.id,
        locale: account.locale,
        timeZone: account.timeZone,
        variables: {
          username: account.username,
          updatedAtFormatted: now.toISOString(),
          settingsUrl: `${appUrl}/settings`,
        },
      },
      clock,
    });

    return { email: account.pendingEmail };
  });
}

/**
 * 修改用户名：校验 3–20 位 ASCII 字母/数字/下划线、180 天冷却期（V1 默认配置）及保留/别名冲突，写入历史别名。
 */
export async function changeUsername(
  deps: Pick<IdentityDeps, "db" | "clock">,
  input: { accountId: number; newUsername: string }
): Promise<{ username: string; previousUsername: string; nextEligibleAt: string }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const { username, usernameLower } = assertValidUsername(input.newUsername);
  const cooldownDays = getValidatedV1Defaults().usernameChangeCooldownDays;
  const cooldownMs = cooldownDays * 24 * 60 * 60 * 1000;

  return deps.db.transaction(async (tx) => {
    const locked = await tx
      .select({
        id: accounts.id,
        username: accounts.username,
        usernameLower: accounts.usernameLower,
        usernameChangedAt: accounts.usernameChangedAt,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    const account = locked[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
    }

    if (account.usernameLower === usernameLower) {
      throw new IdentityError("SAME_USERNAME", 400, "新用户名不能与当前用户名相同");
    }

    if (account.usernameChangedAt) {
      const elapsed = now.getTime() - account.usernameChangedAt.getTime();
      if (elapsed < cooldownMs) {
        const nextDate = new Date(account.usernameChangedAt.getTime() + cooldownMs);
        throw new IdentityError(
          "USERNAME_CHANGE_COOLDOWN",
          429,
          `用户名修改冷却期为 ${cooldownDays} 天，下次可修改时间：${nextDate.toISOString().slice(0, 10)}`
        );
      }
    }

    if (await isUsernameReserved(tx, usernameLower)) {
      throw new IdentityError("USERNAME_TAKEN", 409, "该用户名已被占用或历史保留，请更换其他名称");
    }

    await tx
      .insert(usernameAliases)
      .values({
        accountId: account.id,
        aliasUsername: account.username,
        aliasUsernameLower: account.usernameLower,
        createdAt: now,
      })
      .onConflictDoNothing({ target: usernameAliases.aliasUsernameLower });

    await tx
      .update(accounts)
      .set({
        username,
        usernameLower,
        usernameChangedAt: now,
        updatedAt: now,
      })
      .where(eq(accounts.id, account.id));

    return {
      username,
      previousUsername: account.username,
      nextEligibleAt: new Date(now.getTime() + cooldownMs).toISOString(),
    };
  });
}

/**
 * 解析公开个人主页（支持活跃用户、历史别名重定向以及注销后匿名化展示）。
 */
export async function resolvePublicProfileByUsername(
  db: Database,
  rawUsername: string
): Promise<PublicProfileResolution> {
  const normalized = rawUsername.trim().toLowerCase();
  if (!normalized || normalized.length > 20) {
    return { kind: "not_found" };
  }

  const directRows = await db
    .select({
      id: accounts.id,
      publicId: accounts.publicId,
      username: accounts.username,
      bio: accounts.bio,
      avatarUrl: accounts.avatarUrl,
      role: accounts.role,
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      status: accounts.status,
      deletedAt: accounts.deletedAt,
      createdAt: accounts.createdAt,
    })
    .from(accounts)
    .where(eq(accounts.usernameLower, normalized))
    .limit(1);

  const direct = directRows[0];
  if (direct) {
    if (direct.deletedAt !== null || direct.status === "deleted") {
      return {
        kind: "deleted",
        profile: {
          publicId: direct.publicId,
          displayName: "已注销用户",
          status: "deleted",
        },
      };
    }

    return {
      kind: "active",
      accountId: direct.id,
      profile: {
        publicId: direct.publicId,
        username: direct.username,
        bio: direct.bio ?? null,
        avatarUrl: direct.avatarUrl ?? null,
        role: direct.role,
        trustLevel: direct.manualTrustLevelOverride ?? direct.trustLevel,
        status: direct.status,
        createdAt: direct.createdAt.toISOString(),
      },
    };
  }

  const aliasRows = await db
    .select({
      publicId: accounts.publicId,
      username: accounts.username,
      status: accounts.status,
      deletedAt: accounts.deletedAt,
    })
    .from(usernameAliases)
    .innerJoin(accounts, eq(usernameAliases.accountId, accounts.id))
    .where(eq(usernameAliases.aliasUsernameLower, normalized))
    .limit(1);

  const aliased = aliasRows[0];
  if (!aliased) {
    return { kind: "not_found" };
  }

  if (aliased.deletedAt !== null || aliased.status === "deleted") {
    return {
      kind: "deleted",
      profile: {
        publicId: aliased.publicId,
        displayName: "已注销用户",
        status: "deleted",
      },
    };
  }

  return {
    kind: "alias_redirect",
    canonicalUsername: aliased.username,
  };
}

/**
 * 批量解析正文中的 @用户名 提及（兼容历史曾用名别名，避免 N+1 查库）。
 */
export async function resolveMentions(
  db: Database,
  usernames: string[]
): Promise<Map<string, ResolvedMention>> {
  const uniqueLowers = Array.from(
    new Set(
      usernames
        .map((u) => u.trim().toLowerCase())
        .filter((u) => u.length >= 3 && u.length <= 20)
    )
  ).slice(0, 20);

  const result = new Map<string, ResolvedMention>();
  if (uniqueLowers.length === 0) {
    return result;
  }

  const [directRows, aliasRows] = await Promise.all([
    db
      .select({
        accountId: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        usernameLower: accounts.usernameLower,
      })
      .from(accounts)
      .where(
        and(inArray(accounts.usernameLower, uniqueLowers), isNull(accounts.deletedAt))
      ),
    db
      .select({
        aliasLower: usernameAliases.aliasUsernameLower,
        accountId: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
      })
      .from(usernameAliases)
      .innerJoin(accounts, eq(usernameAliases.accountId, accounts.id))
      .where(
        and(
          inArray(usernameAliases.aliasUsernameLower, uniqueLowers),
          isNull(accounts.deletedAt)
        )
      ),
  ]);

  for (const row of directRows) {
    result.set(row.usernameLower, {
      accountId: row.accountId,
      publicId: row.publicId,
      username: row.username,
    });
  }

  for (const row of aliasRows) {
    if (!result.has(row.aliasLower)) {
      result.set(row.aliasLower, {
        accountId: row.accountId,
        publicId: row.publicId,
        username: row.username,
      });
    }
  }

  return result;
}

/**
 * 注销账户：
 * - 强制要求身份重验证；
 * - 立即吊销全部活跃会话；
 * - 匿名化状态并清空邮箱/密码/OAuth 以允许原邮箱重新验证注册（从 TL0 起步）；
 * - 永久保留原用户名与历史别名，严禁其他用户注册或冒用。
 */
export async function deleteAccount(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  input: {
    accountId: number;
    sessionPublicId: string;
    beforeDeleteGuard?: (accountId: number) => Promise<void>;
  }
): Promise<{ deleted: true; reservedUsername: string; revokedSessions: number }> {
  const reauthed = await isSessionReauthenticated(deps, input.sessionPublicId);
  if (!reauthed) {
    throw new IdentityError("REAUTH_REQUIRED", 403, "注销账户前请先完成身份重新验证");
  }

  if (input.beforeDeleteGuard) {
    await input.beforeDeleteGuard(input.accountId);
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const snapshot = await deps.db.transaction(async (tx) => {
    const locked = await tx
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        usernameLower: accounts.usernameLower,
        emailLower: accounts.emailLower,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    const account = locked[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "账户不存在或已注销");
    }

    await tx
      .insert(usernameAliases)
      .values({
        accountId: account.id,
        aliasUsername: account.username,
        aliasUsernameLower: account.usernameLower,
        createdAt: now,
      })
      .onConflictDoNothing({ target: usernameAliases.aliasUsernameLower });

    await tx
      .update(accounts)
      .set({
        email: null,
        emailLower: null,
        pendingEmail: null,
        passwordHash: null,
        emailVerifiedAt: null,
        avatarUrl: null,
        status: "deleted",
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(accounts.id, account.id));

    await tx.delete(accountAvatars).where(eq(accountAvatars.accountId, account.id));
    await tx.delete(oauthIdentities).where(eq(oauthIdentities.accountId, account.id));

    await tx
      .update(authTokens)
      .set({ consumedAt: sql`COALESCE(${authTokens.consumedAt}, ${now})` })
      .where(and(eq(authTokens.accountId, account.id), isNull(authTokens.consumedAt)));

    return account;
  });

  // 闭合事项 A/B：若注销前绑定邮箱仍在白名单内，投递场景 #10 完成通知；绝不向非白名单域发信
  if (snapshot.emailLower) {
    const allowed = await isEmailDomainAllowed(
      { db: deps.db, redis: deps.redis, clock },
      snapshot.emailLower,
      { expectEmailAddress: true }
    ).catch(() => false);
    if (allowed) {
      await enqueueOutboxEvent(deps.db, {
        eventType: "identity.account.deleted.v1",
        idempotencyKey: `acct-deleted:${snapshot.publicId}:${now.getTime()}`,
        payload: {
          eventType: "identity.account.deleted.v1",
          idempotencyKey: `acct-deleted:${snapshot.publicId}:${now.getTime()}`,
          to: snapshot.emailLower,
          recipientAccountId: snapshot.id,
          locale: snapshot.locale,
          timeZone: snapshot.timeZone,
          variables: {
            requestPublicId: "SELF_DELETE",
            outcomeSummary: "账户资料已完成自主注销匿名化处理，历史用户名已永久保留。",
            completedAtFormatted: now.toISOString(),
          },
        },
        clock,
      });
    }
  }

  const revokedSessions = await revokeAllSessionsForAccount(deps, input.accountId);

  return {
    deleted: true,
    reservedUsername: snapshot.username,
    revokedSessions,
  };
}

/**
 * 供合规隐私删除请求（erasure）审批通过后执行的账户受控匿名化停用：
 * - 立即冻结并发活跃会话与后续操作；
 * - 保留历史用户名别名与审计标识，不篡改既有历史交易与讨论内容。
 */
export async function anonymizeAccountByPrivacyRequest(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  input: { accountId: number }
): Promise<{
  anonymized: boolean;
  alreadyDeleted: boolean;
  accountPublicId: string | null;
  reservedUsername: string | null;
  revokedSessions: number;
  emailSnapshot: { emailLower: string; locale: string; timeZone: string } | null;
}> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const snapshot = await deps.db.transaction(async (tx) => {
    const locked = await tx
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        usernameLower: accounts.usernameLower,
        emailLower: accounts.emailLower,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
        deletedAt: accounts.deletedAt,
      })
      .from(accounts)
      .where(eq(accounts.id, input.accountId))
      .for("update")
      .limit(1);

    const account = locked[0];
    if (!account) {
      return null;
    }
    if (account.deletedAt) {
      return {
        alreadyDeleted: true as const,
        accountPublicId: account.publicId,
        reservedUsername: account.username,
        emailSnapshot: null,
      };
    }

    await tx
      .insert(usernameAliases)
      .values({
        accountId: account.id,
        aliasUsername: account.username,
        aliasUsernameLower: account.usernameLower,
        createdAt: now,
      })
      .onConflictDoNothing({ target: usernameAliases.aliasUsernameLower });

    await tx
      .update(accounts)
      .set({
        email: null,
        emailLower: null,
        pendingEmail: null,
        passwordHash: null,
        emailVerifiedAt: null,
        avatarUrl: null,
        status: "deleted",
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(accounts.id, account.id));

    await tx.delete(accountAvatars).where(eq(accountAvatars.accountId, account.id));
    await tx.delete(oauthIdentities).where(eq(oauthIdentities.accountId, account.id));

    await tx
      .update(authTokens)
      .set({ consumedAt: sql`COALESCE(${authTokens.consumedAt}, ${now})` })
      .where(and(eq(authTokens.accountId, account.id), isNull(authTokens.consumedAt)));

    return {
      alreadyDeleted: false as const,
      accountPublicId: account.publicId,
      reservedUsername: account.username,
      emailSnapshot: account.emailLower
        ? {
            emailLower: account.emailLower,
            locale: account.locale,
            timeZone: account.timeZone,
          }
        : null,
    };
  });

  if (!snapshot) {
    return {
      anonymized: false,
      alreadyDeleted: false,
      accountPublicId: null,
      reservedUsername: null,
      revokedSessions: 0,
      emailSnapshot: null,
    };
  }

  const revokedSessions = await revokeAllSessionsForAccount(deps, input.accountId);
  return {
    anonymized: !snapshot.alreadyDeleted,
    alreadyDeleted: snapshot.alreadyDeleted,
    accountPublicId: snapshot.accountPublicId,
    reservedUsername: snapshot.reservedUsername,
    revokedSessions,
    emailSnapshot: snapshot.emailSnapshot,
  };
}

/**
 * 供个人数据导出 Worker 使用的本人账号脱敏快照（严禁选出 passwordHash 或认证 Token）。
 */
export async function getOwnPrivacyExportAccountSnapshot(
  db: Database,
  accountId: number
) {
  const [accountRows, aliasRows] = await Promise.all([
    db
      .select({
        publicId: accounts.publicId,
        username: accounts.username,
        email: accounts.email,
        role: accounts.role,
        trustLevel: accounts.trustLevel,
        status: accounts.status,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
        residenceCountryCode: accounts.residenceCountryCode,
        emailVerifiedAt: accounts.emailVerifiedAt,
        createdAt: accounts.createdAt,
      })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1),
    db
      .select({
        aliasUsername: usernameAliases.aliasUsername,
        createdAt: usernameAliases.createdAt,
      })
      .from(usernameAliases)
      .where(eq(usernameAliases.accountId, accountId)),
  ]);

  const row = accountRows[0];
  if (!row) return null;
  return {
    publicId: row.publicId,
    username: row.username,
    email: row.email,
    role: row.role,
    trustLevel: row.trustLevel,
    status: row.status,
    locale: row.locale,
    timeZone: row.timeZone,
    residenceCountryCode: row.residenceCountryCode,
    emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    usernameAliases: aliasRows.map((a) => ({
      aliasUsername: a.aliasUsername,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

/**
 * 读取指定账号当前公开个人简介。
 */
export async function getAccountBio(
  db: Database,
  accountId: number
): Promise<string> {
  const rows = await db
    .select({ bio: accounts.bio })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1);
  return rows[0]?.bio ?? "";
}

/**
 * 更新账号公开个人简介（最大 280 字，纯文本保存）。
 */
export async function updateAccountBio(
  deps: IdentityDeps,
  input: { accountId: number; bio: string }
): Promise<{ bio: string }> {
  const normalized = input.bio.replace(/\r\n/g, "\n").trim();
  if (normalized.length > 280) {
    throw new IdentityError("INVALID_BIO", 400, "个人简介长度不能超过 280 个字符");
  }
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  await deps.db
    .update(accounts)
    .set({
      bio: normalized.length > 0 ? normalized : null,
      updatedAt: now,
    })
    .where(eq(accounts.id, input.accountId));

  return { bio: normalized };
}
