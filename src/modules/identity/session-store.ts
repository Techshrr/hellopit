import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import type Redis from "ioredis";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { generateOpaqueToken, hashSecretToken } from "@/shared/security";
import { privateUserChannel, publishRealtimeEvent } from "@/shared/realtime";
import { isEmailDomainAllowed } from "./email-allowlist-service";
import { accounts, sessions } from "./schema";

const REDIS_SESSION_PREFIX = "sess:";

export interface PublicSessionUser {
  publicId: string;
  username: string;
  role: string;
  trustLevel: number;
  emailVerified: boolean;
  emailDomainAllowed?: boolean;
  status: string;
  locale?: string;
  timeZone?: string;
  avatarUrl?: string | null;
}

export interface SessionInfo {
  publicId: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastSeenAt: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface AuthenticatedContext {
  accountId: number;
  sessionPublicId: string;
  tokenHash: string;
  user: PublicSessionUser;
}

interface CachedSessionPayload {
  sessionPublicId: string;
  accountId: number;
  expiresAtMs: number;
}

export interface SessionStoreDeps {
  db: Database;
  redis: Redis;
  clock?: Clock;
  sessionTtlDays?: number;
}

function sessionCacheKey(tokenHash: string): string {
  return `${REDIS_SESSION_PREFIX}${tokenHash}`;
}

function toPublicUser(row: {
  publicId: string;
  username: string;
  role: string;
  trustLevel: number;
  manualTrustLevelOverride: number | null;
  emailVerifiedAt: Date | null;
  emailDomainAllowed?: boolean;
  status: string;
  locale?: string;
  timeZone?: string;
  avatarUrl?: string | null;
}): PublicSessionUser {
  return {
    publicId: row.publicId,
    username: row.username,
    role: row.role,
    trustLevel: row.manualTrustLevelOverride ?? row.trustLevel,
    emailVerified: row.emailVerifiedAt !== null,
    emailDomainAllowed: row.emailDomainAllowed ?? true,
    status: row.status,
    locale: row.locale ?? "zh-CN",
    timeZone: row.timeZone ?? "UTC",
    avatarUrl: row.avatarUrl ?? null,
  };
}

function isAccountBlocked(account: {
  status: string;
  bannedUntil: Date | null;
  deletedAt: Date | null;
}, now: Date): boolean {
  if (account.deletedAt !== null) {
    return true;
  }
  if (account.status === "deleted") {
    return true;
  }
  if (account.status === "banned") {
    if (!account.bannedUntil || account.bannedUntil > now) {
      return true;
    }
  }
  return false;
}

export async function createStatefulSession(
  deps: SessionStoreDeps,
  input: {
    accountId: number;
    userAgent?: string | null;
    ipAddress?: string | null;
  }
): Promise<{ rawToken: string; sessionPublicId: string; expiresAt: Date }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ttlDays = deps.sessionTtlDays ?? 14;
  const ttlSeconds = ttlDays * 24 * 60 * 60;
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashSecretToken(rawToken);

  const created = await withPublicIdCollisionRetry(async (publicId) => {
    const rows = await deps.db
      .insert(sessions)
      .values({
        publicId,
        accountId: input.accountId,
        tokenHash,
        userAgent: input.userAgent ? input.userAgent.slice(0, 500) : null,
        ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
        expiresAt,
        lastSeenAt: now,
        createdAt: now,
      })
      .returning({ publicId: sessions.publicId });

    return rows[0]!;
  });

  const payload: CachedSessionPayload = {
    sessionPublicId: created.publicId,
    accountId: input.accountId,
    expiresAtMs: expiresAt.getTime(),
  };

  await deps.redis.set(
    sessionCacheKey(tokenHash),
    JSON.stringify(payload),
    "EX",
    ttlSeconds
  );

  return {
    rawToken,
    sessionPublicId: created.publicId,
    expiresAt,
  };
}

export async function authenticateSessionToken(
  deps: SessionStoreDeps,
  rawToken: string
): Promise<AuthenticatedContext | null> {
  if (!rawToken || rawToken.length < 16) {
    return null;
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const tokenHash = hashSecretToken(rawToken);
  const cacheKey = sessionCacheKey(tokenHash);

  let sessionMeta: CachedSessionPayload | null = null;
  const cachedRaw = await deps.redis.get(cacheKey);
  if (cachedRaw) {
    try {
      const parsed = JSON.parse(cachedRaw) as CachedSessionPayload;
      if (parsed.expiresAtMs > now.getTime()) {
        sessionMeta = parsed;
      } else {
        await deps.redis.del(cacheKey);
      }
    } catch {
      await deps.redis.del(cacheKey);
    }
  }

  if (!sessionMeta) {
    const dbRows = await deps.db
      .select({
        sessionPublicId: sessions.publicId,
        accountId: sessions.accountId,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now)
        )
      )
      .limit(1);

    const row = dbRows[0];
    if (!row) {
      return null;
    }

    sessionMeta = {
      sessionPublicId: row.sessionPublicId,
      accountId: row.accountId,
      expiresAtMs: row.expiresAt.getTime(),
    };

    const remainingSeconds = Math.max(
      1,
      Math.floor((row.expiresAt.getTime() - now.getTime()) / 1000)
    );
    await deps.redis.set(cacheKey, JSON.stringify(sessionMeta), "EX", remainingSeconds);
  }

  const accountRows = await deps.db
    .select({
      id: accounts.id,
      publicId: accounts.publicId,
      username: accounts.username,
      emailLower: accounts.emailLower,
      role: accounts.role,
      isBootstrapAdmin: accounts.isBootstrapAdmin,
      locale: accounts.locale,
      timeZone: accounts.timeZone,
      avatarUrl: accounts.avatarUrl,
      trustLevel: accounts.trustLevel,
      manualTrustLevelOverride: accounts.manualTrustLevelOverride,
      emailVerifiedAt: accounts.emailVerifiedAt,
      status: accounts.status,
      bannedUntil: accounts.bannedUntil,
      deletedAt: accounts.deletedAt,
    })
    .from(accounts)
    .where(eq(accounts.id, sessionMeta.accountId))
    .limit(1);

  const account = accountRows[0];
  if (!account || isAccountBlocked(account, now)) {
    await deps.redis.del(cacheKey);
    return null;
  }

  const isLocalBootstrapAdmin = account.isBootstrapAdmin && account.role === "admin";
  const emailDomainAllowed = isLocalBootstrapAdmin
    ? true
    : account.emailLower
      ? await isEmailDomainAllowed(
          { db: deps.db, redis: deps.redis, clock: deps.clock },
          account.emailLower,
          { expectEmailAddress: true }
        )
      : false;

  return {
    accountId: account.id,
    sessionPublicId: sessionMeta.sessionPublicId,
    tokenHash,
    user: toPublicUser({
      ...account,
      emailDomainAllowed,
    }),
  };
}

export async function revokeSessionByToken(
  deps: Pick<SessionStoreDeps, "db" | "redis" | "clock">,
  rawToken: string
): Promise<boolean> {
  if (!rawToken) {
    return false;
  }
  const tokenHash = hashSecretToken(rawToken);
  const now = (deps.clock ?? systemClock).now();

  const updated = await deps.db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id, accountId: sessions.accountId });

  await deps.redis.del(sessionCacheKey(tokenHash));
  if (updated[0]) {
    await publishRealtimeEvent(
      privateUserChannel(updated[0].accountId),
      "session.revoked",
      "user",
      { reason: "logged_out" },
      deps.redis
    );
  }
  return updated.length > 0;
}

export async function revokeSessionByPublicId(
  deps: Pick<SessionStoreDeps, "db" | "redis" | "clock">,
  input: { accountId: number; sessionPublicId: string }
): Promise<boolean> {
  const now = (deps.clock ?? systemClock).now();
  const updated = await deps.db
    .update(sessions)
    .set({ revokedAt: now })
    .where(
      and(
        eq(sessions.accountId, input.accountId),
        eq(sessions.publicId, input.sessionPublicId),
        isNull(sessions.revokedAt)
      )
    )
    .returning({ tokenHash: sessions.tokenHash });

  if (updated.length === 0) {
    return false;
  }

  await deps.redis.del(...updated.map((row) => sessionCacheKey(row.tokenHash)));
  return true;
}

export async function revokeAllSessionsForAccount(
  deps: Pick<SessionStoreDeps, "db" | "redis" | "clock">,
  accountId: number,
  exceptTokenHash?: string
): Promise<number> {
  const now = (deps.clock ?? systemClock).now();
  const condition = exceptTokenHash
    ? and(
        eq(sessions.accountId, accountId),
        isNull(sessions.revokedAt),
        ne(sessions.tokenHash, exceptTokenHash)
      )
    : and(eq(sessions.accountId, accountId), isNull(sessions.revokedAt));

  const updated = await deps.db
    .update(sessions)
    .set({ revokedAt: now })
    .where(condition)
    .returning({ tokenHash: sessions.tokenHash });

  if (updated.length > 0) {
    await deps.redis.del(...updated.map((row) => sessionCacheKey(row.tokenHash)));
  }
  if (!exceptTokenHash) {
    await publishRealtimeEvent(
      privateUserChannel(accountId),
      "session.revoked",
      "user",
      { reason: "all_sessions_revoked" },
      deps.redis
    );
  }

  return updated.length;
}

export async function listActiveSessionsForAccount(
  db: Database,
  accountId: number,
  currentTokenHash: string,
  clock: Clock = systemClock
): Promise<SessionInfo[]> {
  const now = clock.now();
  const rows = await db
    .select({
      publicId: sessions.publicId,
      tokenHash: sessions.tokenHash,
      userAgent: sessions.userAgent,
      ipAddress: sessions.ipAddress,
      lastSeenAt: sessions.lastSeenAt,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.accountId, accountId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now)
      )
    )
    .orderBy(desc(sessions.lastSeenAt), desc(sessions.id));

  return rows.map((row) => ({
    publicId: row.publicId,
    userAgent: row.userAgent,
    ipAddress: row.ipAddress,
    lastSeenAt: row.lastSeenAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    isCurrent: row.tokenHash === currentTokenHash,
  }));
}
