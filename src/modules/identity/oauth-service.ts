import crypto from "node:crypto";
import { and, eq, isNull, ne } from "drizzle-orm";
import type {
  GitHubOAuthAdapter,
  GitHubOAuthUserProfile,
  GoogleOAuthAdapter,
  GoogleOAuthUserProfile,
} from "@/shared/adapters";
import { createGoogleOAuthAdapter } from "@/shared/adapters";
import { systemClock } from "@/shared/clock";
import { createLogger } from "@/shared/logger";
import { enqueueOutboxEvent } from "@/shared/outbox";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  constantTimeEqual,
  consumeRateLimit,
  generateOpaqueToken,
  generatePkcePair,
  hashPassword,
  hashSecretToken,
  verifyPassword,
} from "@/shared/security";
import { IdentityError } from "./errors";
import {
  assertEmailDomainAllowed,
  isEmailDomainAllowed,
  normalizeEmailDomainForAllowlist,
} from "./email-allowlist-service";
import { dispatchIdentityTemplatedEmail } from "./email-helper";
import { getRegistrationPolicy } from "./invite-service";
import { accounts, authTokens, oauthIdentities } from "./schema";
import type { AuthSessionResult, IdentityDeps } from "./service";
import { createStatefulSession, type AuthenticatedContext } from "./session-store";
import { assertValidPassword } from "./validators";
import { isUsernameReserved } from "./username-guard";

const logger = createLogger("identity-oauth");

const OAUTH_STATE_PREFIX = "oauth:state:";
const OAUTH_PENDING_SIGNUP_PREFIX = "oauth:pending_signup:";
const REAUTH_KEY_PREFIX = "reauth:sess:";
const REAUTH_TTL_SECONDS = 300;
const OAUTH_STATE_TTL_SECONDS = 600;
const OAUTH_PENDING_SIGNUP_TTL_SECONDS = 600;

export type OAuthProvider = "github" | "google";
export type OAuthIntent = "login" | "bind" | "reauth";
export type GitHubOAuthIntent = OAuthIntent;

export interface IdentityOAuthDeps extends IdentityDeps {
  githubOAuthAdapter: GitHubOAuthAdapter;
  googleOAuthAdapter?: GoogleOAuthAdapter;
}

interface StoredOAuthState {
  provider?: OAuthProvider;
  intent: OAuthIntent;
  expectedAccountId: number | null;
  expectedSessionPublicId: string | null;
  codeVerifier: string;
  nonce?: string;
  flowSecretHash: string;
  redirectUri: string;
}

interface StoredPendingOAuthSignup {
  provider?: OAuthProvider;
  providerUserId?: string;
  githubUserId?: string;
  login: string;
  emailLower: string;
  emailVerified: boolean;
  expiresAtMs: number;
}

export interface PendingOAuthSignupPreview {
  provider: OAuthProvider;
  login: string;
  email: string;
  emailVerified: boolean;
  expiresAt: Date;
}

export type PendingGitHubSignupPreview = PendingOAuthSignupPreview;

export type OAuthCallbackOutcome =
  | ({ intent: "login"; created: boolean } & AuthSessionResult)
  | {
      intent: "pending_signup";
      pendingToken: string;
      expiresAt: Date;
      preview: Omit<PendingOAuthSignupPreview, "expiresAt">;
    }
  | { intent: "bind"; provider: OAuthProvider; githubLogin: string; providerLogin: string }
  | { intent: "reauth"; reauthenticated: true };

export interface AccountCredentialsSummary {
  hasPassword: boolean;
  github: {
    connected: boolean;
    login: string | null;
    email: string | null;
  } | null;
  google: {
    connected: boolean;
    login: string | null;
    email: string | null;
  } | null;
  reauthenticated: boolean;
}

function oauthStateKey(stateToken: string): string {
  return `${OAUTH_STATE_PREFIX}${hashSecretToken(stateToken)}`;
}

function oauthPendingSignupKey(pendingToken: string): string {
  return `${OAUTH_PENDING_SIGNUP_PREFIX}${hashSecretToken(pendingToken)}`;
}

function reauthRedisKey(sessionPublicId: string): string {
  return `${REAUTH_KEY_PREFIX}${sessionPublicId}`;
}

export async function isSessionReauthenticated(
  deps: Pick<IdentityDeps, "redis">,
  sessionPublicId: string
): Promise<boolean> {
  const val = await deps.redis.get(reauthRedisKey(sessionPublicId));
  return val === "1";
}

export async function markSessionReauthenticated(
  deps: Pick<IdentityDeps, "redis">,
  sessionPublicId: string
): Promise<void> {
  await deps.redis.set(reauthRedisKey(sessionPublicId), "1", "EX", REAUTH_TTL_SECONDS);
}

function providerLabel(provider: OAuthProvider): string {
  return provider === "google" ? "Google" : "GitHub";
}

function getDefaultRedirectUri(
  deps: Pick<IdentityDeps, "appUrl">,
  provider: OAuthProvider = "github"
): string {
  const base = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/api/v1/auth/${provider}/callback`;
}

function buildSanitizedBaseUsername(login: string, provider: OAuthProvider = "github"): string {
  let cleaned = login.replace(/[^A-Za-z0-9_]/g, "_").replace(/_+/g, "_");
  cleaned = cleaned.replace(/^_+|_+$/g, "");
  if (!cleaned) {
    cleaned = provider === "google" ? "gg_member" : "gh_member";
  }
  if (cleaned.length < 3) {
    const suffix = provider === "google" ? "_gg" : "_gh";
    cleaned = `${cleaned}${suffix}`.slice(0, 20);
    while (cleaned.length < 3) {
      cleaned = `${cleaned}0`;
    }
  }
  return cleaned.slice(0, 20);
}

function makeCollisionSuffix(): string {
  return crypto.randomBytes(2).toString("hex");
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code =
    (error as { code?: string; cause?: { code?: string } }).code ??
    (error as { cause?: { code?: string } }).cause?.code;
  return code === "23505";
}

export async function startOAuthFlow(
  deps: IdentityOAuthDeps,
  input: {
    provider: OAuthProvider;
    intent: OAuthIntent;
    currentSession?: AuthenticatedContext | null;
    redirectUri?: string;
  }
): Promise<{ authorizeUrl: string; state: string; flowSecret: string }> {
  if (input.intent === "bind" || input.intent === "reauth") {
    if (!input.currentSession) {
      throw new IdentityError("UNAUTHORIZED", 401, "请先登录后再执行账号授权操作");
    }
    if (!input.currentSession.user.emailVerified) {
      throw new IdentityError("EMAIL_NOT_VERIFIED", 403, "请先完成邮箱验证后再执行该操作");
    }
    if (input.intent === "bind") {
      const reauthed = await isSessionReauthenticated(
        deps,
        input.currentSession.sessionPublicId
      );
      if (!reauthed) {
        throw new IdentityError(
          "REAUTH_REQUIRED",
          403,
          "绑定第三方登录凭据前，请先完成身份重新验证"
        );
      }
    }
  }

  const state = generateOpaqueToken(24);
  const flowSecret = generateOpaqueToken(24);
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const nonce = input.provider === "google" ? generateOpaqueToken(24) : undefined;
  const redirectUri = input.redirectUri ?? getDefaultRedirectUri(deps, input.provider);

  const stored: StoredOAuthState = {
    provider: input.provider,
    intent: input.intent,
    expectedAccountId: input.currentSession?.accountId ?? null,
    expectedSessionPublicId: input.currentSession?.sessionPublicId ?? null,
    codeVerifier,
    nonce,
    flowSecretHash: hashSecretToken(flowSecret),
    redirectUri,
  };

  await deps.redis.set(
    oauthStateKey(state),
    JSON.stringify(stored),
    "EX",
    OAUTH_STATE_TTL_SECONDS
  );

  let authorizeUrl: string;
  if (input.provider === "google") {
    const adapter = deps.googleOAuthAdapter ?? createGoogleOAuthAdapter();
    authorizeUrl = adapter.buildAuthorizationUrl({
      state,
      nonce: nonce!,
      codeChallenge,
      redirectUri,
    });
  } else {
    authorizeUrl = deps.githubOAuthAdapter.buildAuthorizationUrl({
      state,
      codeChallenge,
      redirectUri,
    });
  }

  return { authorizeUrl, state, flowSecret };
}

export async function startGitHubOAuthFlow(
  deps: IdentityOAuthDeps,
  input: {
    intent: GitHubOAuthIntent;
    currentSession?: AuthenticatedContext | null;
    redirectUri?: string;
  }
): Promise<{ authorizeUrl: string; state: string; flowSecret: string }> {
  return startOAuthFlow(deps, { ...input, provider: "github" });
}

export async function startGoogleOAuthFlow(
  deps: IdentityOAuthDeps,
  input: {
    intent: OAuthIntent;
    currentSession?: AuthenticatedContext | null;
    redirectUri?: string;
  }
): Promise<{ authorizeUrl: string; state: string; flowSecret: string }> {
  return startOAuthFlow(deps, { ...input, provider: "google" });
}

interface NormalizedOAuthProfile {
  provider: OAuthProvider;
  providerUserId: string;
  login: string;
  email: string | null;
  emailVerified: boolean;
  avatarUrl?: string | null;
}

export async function handleOAuthCallback(
  deps: IdentityOAuthDeps,
  input: {
    provider: OAuthProvider;
    state: string;
    code: string;
    flowSecret: string;
    currentSession?: AuthenticatedContext | null;
    legalConsentAccepted?: boolean;
    remoteIp?: string;
    userAgent?: string | null;
  }
): Promise<OAuthCallbackOutcome> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const label = providerLabel(input.provider);
  const ipKey = input.remoteIp?.trim() || "unknown";

  const ipLimit = await consumeRateLimit(deps.redis, `auth:oauth:ip:${ipKey}`, {
    limit: 30,
    windowSeconds: 600,
  });
  if (!ipLimit.allowed) {
    throw new IdentityError("RATE_LIMITED", 429, "OAuth 请求过于频繁，请稍后再试");
  }

  if (!input.state || !input.code || !input.flowSecret) {
    throw new IdentityError("OAUTH_STATE_INVALID", 400, "缺少 OAuth 状态参数或授权码");
  }

  // 原子读取并作废一次性 State，防止回调重放
  const key = oauthStateKey(input.state);
  const txRes = await deps.redis.multi().get(key).del(key).exec();
  const rawStored = txRes?.[0]?.[1] as string | null | undefined;
  if (!rawStored) {
    throw new IdentityError("OAUTH_STATE_INVALID", 400, "OAuth 状态无效或已过期，请重新发起授权");
  }

  let stored: StoredOAuthState;
  try {
    stored = JSON.parse(rawStored) as StoredOAuthState;
  } catch {
    throw new IdentityError("OAUTH_STATE_INVALID", 400, "OAuth 状态数据损坏");
  }

  if ((stored.provider ?? "github") !== input.provider) {
    throw new IdentityError("OAUTH_STATE_INVALID", 400, "OAuth 登录通道与状态参数不匹配");
  }

  if (!constantTimeEqual(hashSecretToken(input.flowSecret), stored.flowSecretHash)) {
    throw new IdentityError("OAUTH_FLOW_COOKIE_MISMATCH", 400, "OAuth 浏览器绑定校验未通过");
  }

  if (stored.intent === "bind" || stored.intent === "reauth") {
    if (
      !input.currentSession ||
      input.currentSession.accountId !== stored.expectedAccountId ||
      input.currentSession.sessionPublicId !== stored.expectedSessionPublicId
    ) {
      throw new IdentityError("OAUTH_SESSION_MISMATCH", 403, "当前登录会话与发起授权会话不一致");
    }
  }

  let profile: NormalizedOAuthProfile;
  try {
    if (input.provider === "google") {
      if (!stored.nonce) {
        throw new Error("missing OIDC nonce");
      }
      const adapter = deps.googleOAuthAdapter ?? createGoogleOAuthAdapter();
      const gp: GoogleOAuthUserProfile = await adapter.exchangeCodeForProfile({
        code: input.code,
        codeVerifier: stored.codeVerifier,
        expectedNonce: stored.nonce,
        redirectUri: stored.redirectUri,
      });
      profile = {
        provider: "google",
        providerUserId: gp.googleUserId,
        login: gp.login,
        email: gp.email,
        emailVerified: gp.emailVerified,
        avatarUrl: gp.avatarUrl,
      };
    } else {
      const ghp: GitHubOAuthUserProfile = await deps.githubOAuthAdapter.exchangeCodeForProfile({
        code: input.code,
        codeVerifier: stored.codeVerifier,
        redirectUri: stored.redirectUri,
      });
      profile = {
        provider: "github",
        providerUserId: ghp.githubUserId,
        login: ghp.login,
        email: ghp.email,
        emailVerified: ghp.emailVerified,
        avatarUrl: ghp.avatarUrl,
      };
    }
  } catch (error) {
    throw new IdentityError(
      "OAUTH_EXCHANGE_FAILED",
      400,
      error instanceof Error ? `${label} 授权验证失败：${error.message}` : `${label} 授权验证失败`
    );
  }

  if (stored.intent === "reauth") {
    const bound = await deps.db
      .select({ id: oauthIdentities.id, accountId: oauthIdentities.accountId })
      .from(oauthIdentities)
      .where(
        and(
          eq(oauthIdentities.provider, input.provider),
          eq(oauthIdentities.providerUserId, profile.providerUserId)
        )
      )
      .limit(1);

    if (!bound[0] || bound[0].accountId !== input.currentSession!.accountId) {
      throw new IdentityError(
        "OAUTH_REAUTH_MISMATCH",
        403,
        `用于重新验证的 ${label} 账号与当前绑定身份不匹配`
      );
    }

    await markSessionReauthenticated(deps, input.currentSession!.sessionPublicId);
    return { intent: "reauth", reauthenticated: true };
  }

  if (stored.intent === "bind") {
    const accountId = input.currentSession!.accountId;
    const reauthed = await isSessionReauthenticated(deps, input.currentSession!.sessionPublicId);
    if (!reauthed) {
      throw new IdentityError(
        "REAUTH_REQUIRED",
        403,
        `重新验证超时，请重新验证身份后再绑定 ${label}`
      );
    }

    const bindAccountRows = await deps.db
      .select({
        publicId: accounts.publicId,
        username: accounts.username,
        emailLower: accounts.emailLower,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
      })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
      .limit(1);
    const bindAccount = bindAccountRows[0];
    const bindEmail = bindAccount?.emailLower;
    if (!bindAccount || !bindEmail) {
      throw new IdentityError("EMAIL_DOMAIN_NOT_ALLOWED", 403, "绑定第三方凭据前需先绑定白名单内的可用邮箱");
    }
    await assertEmailDomainAllowed(deps, bindEmail, { expectEmailAddress: true });

    await deps.db.transaction(async (tx) => {
      const existingByUid = await tx
        .select({ accountId: oauthIdentities.accountId })
        .from(oauthIdentities)
        .where(
          and(
            eq(oauthIdentities.provider, input.provider),
            eq(oauthIdentities.providerUserId, profile.providerUserId)
          )
        )
        .limit(1);

      if (existingByUid[0]) {
        throw new IdentityError(
          "OAUTH_ALREADY_BOUND_OTHER",
          409,
          `该 ${label} 账号已绑定至其他账户`
        );
      }

      const existingForAcct = await tx
        .select({ id: oauthIdentities.id })
        .from(oauthIdentities)
        .where(
          and(
            eq(oauthIdentities.accountId, accountId),
            eq(oauthIdentities.provider, input.provider)
          )
        )
        .limit(1);

      if (existingForAcct[0]) {
        throw new IdentityError("OAUTH_ALREADY_BOUND", 409, `当前账户已绑定 ${label} 账号`);
      }

      await tx.insert(oauthIdentities).values({
        accountId,
        provider: input.provider,
        providerUserId: profile.providerUserId,
        providerLogin: profile.login,
        providerEmail: profile.email?.toLowerCase() ?? null,
        createdAt: now,
        updatedAt: now,
      });

      const appUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
      const boundEventType =
        input.provider === "google"
          ? "identity.oauth_google.bound.v1"
          : "identity.oauth_github.bound.v1";
      const vars =
        input.provider === "google"
          ? {
              username: bindAccount.username,
              googleAccountLabel: profile.email?.toLowerCase() ?? profile.login,
              boundAtFormatted: now.toISOString(),
              securityUrl: `${appUrl}/settings`,
            }
          : {
              username: bindAccount.username,
              githubLogin: profile.login,
              boundAtFormatted: now.toISOString(),
              securityUrl: `${appUrl}/settings`,
            };

      await enqueueOutboxEvent(tx, {
        eventType: boundEventType,
        idempotencyKey: `oauth-bound:${input.provider}:${bindAccount.publicId}:${now.getTime()}`,
        payload: {
          eventType: boundEventType,
          to: bindEmail,
          recipientAccountId: accountId,
          locale: bindAccount.locale,
          timeZone: bindAccount.timeZone,
          variables: vars,
        },
        clock: deps.clock,
      });
    });

    return {
      intent: "bind",
      provider: input.provider,
      githubLogin: profile.login,
      providerLogin: profile.login,
    };
  }

  // intent === "login"
  const existingLink = await deps.db
    .select({ accountId: oauthIdentities.accountId })
    .from(oauthIdentities)
    .where(
      and(
        eq(oauthIdentities.provider, input.provider),
        eq(oauthIdentities.providerUserId, profile.providerUserId)
      )
    )
    .limit(1);

  if (existingLink[0]) {
    const accountRows = await deps.db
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
      .where(eq(accounts.id, existingLink[0].accountId))
      .limit(1);

    const account = accountRows[0];
    if (!account || account.deletedAt !== null || account.status === "deleted") {
      throw new IdentityError("ACCOUNT_DELETED", 403, "关联的账户已注销");
    }
    if (
      account.status === "banned" &&
      (!account.bannedUntil || account.bannedUntil > now)
    ) {
      throw new IdentityError("ACCOUNT_BANNED", 403, "您的账户已被封禁，暂无法登录");
    }

    const emailDomainAllowed = account.emailLower
      ? await isEmailDomainAllowed(deps, account.emailLower, { expectEmailAddress: true })
      : false;

    await deps.db
      .update(oauthIdentities)
      .set({
        providerLogin: profile.login,
        providerEmail: profile.email?.toLowerCase() ?? null,
        updatedAt: now,
      })
      .where(
        and(
          eq(oauthIdentities.provider, input.provider),
          eq(oauthIdentities.providerUserId, profile.providerUserId)
        )
      );

    const session = await createStatefulSession(deps, {
      accountId: account.id,
      ipAddress: input.remoteIp,
      userAgent: input.userAgent,
    });

    return {
      intent: "login",
      created: false,
      user: {
        publicId: account.publicId,
        username: account.username,
        role: account.role,
        trustLevel: account.manualTrustLevelOverride ?? account.trustLevel,
        emailVerified: account.emailVerifiedAt !== null,
        emailDomainAllowed,
        status: account.status,
      },
      sessionPublicId: session.sessionPublicId,
      rawToken: session.rawToken,
      expiresAt: session.expiresAt,
    };
  }

  // 新建 OAuth 账号：先检查仅邀请码注册开关，防绕过
  const regPolicy = await getRegistrationPolicy(deps.db);
  if (regPolicy.mode === "invite_only") {
    throw new IdentityError(
      "INVITE_ONLY_REGISTRATION",
      403,
      `当前站点已开启仅邀请码注册，无法通过 ${label} OAuth 直接创建新账号；请使用邀请码注册后在设置中绑定`
    );
  }

  // 新建 OAuth 账号：强制要求存在且属于中央白名单域名，严禁无白名单邮箱建号绕过
  const rawProfileEmail = profile.email?.trim() || "";
  if (!rawProfileEmail) {
    throw new IdentityError(
      "EMAIL_DOMAIN_NOT_ALLOWED",
      403,
      `${label} 账户未提供可用的已允许域名邮箱，无法直接注册`
    );
  }
  const normalizedDomainCheck = normalizeEmailDomainForAllowlist(rawProfileEmail, {
    expectEmailAddress: true,
  });
  if (!normalizedDomainCheck?.emailLower) {
    throw new IdentityError(
      "EMAIL_DOMAIN_NOT_ALLOWED",
      403,
      "当前邮箱域名暂未开放使用，请更换受支持的邮箱域名"
    );
  }
  const emailLower = normalizedDomainCheck.emailLower;
  await assertEmailDomainAllowed(deps, emailLower, {
    expectEmailAddress: true,
  });

  // 预检同邮箱本地账户碰撞（防止未验证接管与静默合并）
  const preColliding = await deps.db
    .select({
      id: accounts.id,
      emailVerifiedAt: accounts.emailVerifiedAt,
    })
    .from(accounts)
    .where(and(eq(accounts.emailLower, emailLower), isNull(accounts.deletedAt)))
    .limit(1);

  if (preColliding[0]) {
    if (preColliding[0].emailVerifiedAt === null) {
      throw new IdentityError(
        "OAUTH_EMAIL_TAKEOVER_BLOCKED",
        409,
        `存在同邮箱但尚未验证的本地账户，严禁自动关联或接管；请先验证原账户后再绑定 ${label}`
      );
    }
    throw new IdentityError(
      "OAUTH_EMAIL_EXISTS_REQUIRES_LINKING",
      409,
      `该邮箱已被已有账户使用，请先使用原方式登录后在设置中绑定 ${label}`
    );
  }

  if (input.legalConsentAccepted !== true) {
    const pendingToken = generateOpaqueToken(24);
    const expiresAt = new Date(now.getTime() + OAUTH_PENDING_SIGNUP_TTL_SECONDS * 1000);
    const pendingPayload: StoredPendingOAuthSignup = {
      provider: input.provider,
      providerUserId: profile.providerUserId,
      ...(input.provider === "github" ? { githubUserId: profile.providerUserId } : {}),
      login: profile.login,
      emailLower,
      emailVerified: profile.emailVerified,
      expiresAtMs: expiresAt.getTime(),
    };
    await deps.redis.set(
      oauthPendingSignupKey(pendingToken),
      JSON.stringify(pendingPayload),
      "EX",
      OAUTH_PENDING_SIGNUP_TTL_SECONDS
    );
    return {
      intent: "pending_signup",
      pendingToken,
      expiresAt,
      preview: {
        provider: input.provider,
        login: profile.login,
        email: emailLower,
        emailVerified: profile.emailVerified,
      },
    };
  }

  return finalizeNewOAuthAccount(deps, {
    provider: input.provider,
    providerUserId: profile.providerUserId,
    login: profile.login,
    emailLower,
    emailVerified: profile.emailVerified,
    remoteIp: input.remoteIp,
    userAgent: input.userAgent,
  });
}

export async function handleGitHubOAuthCallback(
  deps: IdentityOAuthDeps,
  input: {
    state: string;
    code: string;
    flowSecret: string;
    currentSession?: AuthenticatedContext | null;
    legalConsentAccepted?: boolean;
    remoteIp?: string;
    userAgent?: string | null;
  }
): Promise<OAuthCallbackOutcome> {
  return handleOAuthCallback(deps, { ...input, provider: "github" });
}

export async function handleGoogleOAuthCallback(
  deps: IdentityOAuthDeps,
  input: {
    state: string;
    code: string;
    flowSecret: string;
    currentSession?: AuthenticatedContext | null;
    legalConsentAccepted?: boolean;
    remoteIp?: string;
    userAgent?: string | null;
  }
): Promise<OAuthCallbackOutcome> {
  return handleOAuthCallback(deps, { ...input, provider: "google" });
}

async function finalizeNewOAuthAccount(
  deps: IdentityDeps,
  input: {
    provider: OAuthProvider;
    providerUserId: string;
    login: string;
    emailLower: string;
    emailVerified: boolean;
    remoteIp?: string;
    userAgent?: string | null;
  }
): Promise<{ intent: "login"; created: true } & AuthSessionResult> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const label = providerLabel(input.provider);
  const emailLower = input.emailLower;
  const emailNormalized = emailLower;
  const isConfirmedVerifiedEmail = Boolean(emailLower && input.emailVerified);
  const rawVerifyToken = !isConfirmedVerifiedEmail && emailLower ? generateOpaqueToken(32) : null;
  const verifyTokenHash = rawVerifyToken ? hashSecretToken(rawVerifyToken) : null;
  const baseUsername = buildSanitizedBaseUsername(input.login, input.provider);

  const createdAccount = await withPublicIdCollisionRetry(async (publicId) => {
    return deps.db.transaction(async (tx) => {
      if (emailLower) {
        const collidingEmail = await tx
          .select({
            id: accounts.id,
            emailVerifiedAt: accounts.emailVerifiedAt,
          })
          .from(accounts)
          .where(and(eq(accounts.emailLower, emailLower), isNull(accounts.deletedAt)))
          .limit(1);

        if (collidingEmail[0]) {
          if (collidingEmail[0].emailVerifiedAt === null) {
            throw new IdentityError(
              "OAUTH_EMAIL_TAKEOVER_BLOCKED",
              409,
              `存在同邮箱但尚未验证的本地账户，严禁自动关联或接管；请先验证原账户后再绑定 ${label}`
            );
          }
          throw new IdentityError(
            "OAUTH_EMAIL_EXISTS_REQUIRES_LINKING",
            409,
            `该邮箱已被已有账户使用，请先使用原方式登录后在设置中绑定 ${label}`
          );
        }
      }

      let candidateUsername = baseUsername;
      for (let attempt = 0; attempt < 5; attempt++) {
        const taken = await isUsernameReserved(tx, candidateUsername.toLowerCase());
        if (!taken) {
          break;
        }
        const suffix = `_${makeCollisionSuffix()}`;
        candidateUsername = `${baseUsername.slice(0, 20 - suffix.length)}${suffix}`;
      }

      try {
        const inserted = await tx
          .insert(accounts)
          .values({
            publicId,
            username: candidateUsername,
            usernameLower: candidateUsername.toLowerCase(),
            email: emailNormalized,
            emailLower,
            passwordHash: null,
            emailVerifiedAt: isConfirmedVerifiedEmail ? now : null,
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
            emailVerifiedAt: accounts.emailVerifiedAt,
            status: accounts.status,
          });

        const account = inserted[0]!;

        await tx.insert(oauthIdentities).values({
          accountId: account.id,
          provider: input.provider,
          providerUserId: input.providerUserId,
          providerLogin: input.login,
          providerEmail: emailLower,
          createdAt: now,
          updatedAt: now,
        });

        if (verifyTokenHash && emailLower) {
          const verifyTtlMin = deps.emailTokenTtlMinutes ?? 60;
          await tx.insert(authTokens).values({
            accountId: account.id,
            purpose: "email_verification",
            tokenHash: verifyTokenHash,
            targetEmail: emailLower,
            expiresAt: new Date(now.getTime() + verifyTtlMin * 60 * 1000),
            createdAt: now,
          });
        }

        return account;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw err;
        }
        throw err;
      }
    });
  });

  if (rawVerifyToken && emailNormalized) {
    const appUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
    const verifyUrl = `${appUrl}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
    const verifyTtlMin = deps.emailTokenTtlMinutes ?? 60;
    try {
      await dispatchIdentityTemplatedEmail(deps, {
        eventType: "identity.email_verification.requested.v1",
        to: emailNormalized,
        recipientAccountId: createdAccount.id,
        accountPublicId: createdAccount.publicId,
        idempotencyKey: `oauth-verify-${createdAccount.publicId}-${verifyTokenHash!.slice(0, 12)}`,
        variables: {
          username: createdAccount.username,
          verifyUrl,
          expiresInMinutes: verifyTtlMin,
        },
      });
    } catch (err) {
      logger.warn("Failed to deliver OAuth fallback verification email", {
        accountPublicId: createdAccount.publicId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const session = await createStatefulSession(deps, {
    accountId: createdAccount.id,
    ipAddress: input.remoteIp,
    userAgent: input.userAgent,
  });

  return {
    intent: "login",
    created: true,
    user: {
      publicId: createdAccount.publicId,
      username: createdAccount.username,
      role: createdAccount.role,
      trustLevel: createdAccount.trustLevel,
      emailVerified: createdAccount.emailVerifiedAt !== null,
      status: createdAccount.status,
    },
    sessionPublicId: session.sessionPublicId,
    rawToken: session.rawToken,
    expiresAt: session.expiresAt,
  };
}

export async function getPendingOAuthSignup(
  deps: Pick<IdentityDeps, "redis">,
  pendingToken: string
): Promise<PendingOAuthSignupPreview | null> {
  const token = pendingToken.trim();
  if (!token) return null;
  const raw = await deps.redis.get(oauthPendingSignupKey(token));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredPendingOAuthSignup;
    return {
      provider: parsed.provider ?? "github",
      login: parsed.login,
      email: parsed.emailLower,
      emailVerified: parsed.emailVerified,
      expiresAt: new Date(parsed.expiresAtMs),
    };
  } catch {
    return null;
  }
}

export const getPendingGitHubOAuthSignup = getPendingOAuthSignup;

export async function cancelPendingOAuthSignup(
  deps: Pick<IdentityDeps, "redis">,
  pendingToken: string
): Promise<void> {
  const token = pendingToken.trim();
  if (!token) return;
  await deps.redis.del(oauthPendingSignupKey(token));
}

export const cancelPendingGitHubOAuthSignup = cancelPendingOAuthSignup;

export async function completePendingOAuthSignup(
  deps: IdentityDeps,
  input: {
    pendingToken: string;
    legalConsentAccepted: boolean;
    remoteIp?: string;
    userAgent?: string | null;
  }
): Promise<{ intent: "login"; created: true } & AuthSessionResult> {
  if (input.legalConsentAccepted !== true) {
    throw new IdentityError(
      "LEGAL_CONSENT_REQUIRED",
      400,
      "请先阅读并勾选同意服务条款、可接受使用政策、隐私政策与 Cookie 政策"
    );
  }

  const token = input.pendingToken.trim();
  if (!token) {
    throw new IdentityError(
      "OAUTH_PENDING_INVALID",
      400,
      "第三方注册确认会话不存在或已过期，请返回登录页重新授权"
    );
  }

  const key = oauthPendingSignupKey(token);
  const txRes = await deps.redis.multi().get(key).del(key).exec();
  const raw = txRes?.[0]?.[1] as string | null | undefined;
  if (!raw) {
    throw new IdentityError(
      "OAUTH_PENDING_INVALID",
      400,
      "第三方注册确认会话已过期或已被使用，请返回登录页重新发起授权"
    );
  }

  let pending: StoredPendingOAuthSignup;
  try {
    pending = JSON.parse(raw) as StoredPendingOAuthSignup;
  } catch {
    throw new IdentityError("OAUTH_PENDING_INVALID", 400, "第三方注册上下文损坏，请重新发起授权");
  }

  const provider: OAuthProvider = pending.provider ?? "github";
  const providerUserId = pending.providerUserId ?? pending.githubUserId ?? "";
  const label = providerLabel(provider);
  if (!providerUserId) {
    throw new IdentityError("OAUTH_PENDING_INVALID", 400, "第三方注册上下文缺少用户标识");
  }

  const regPolicy = await getRegistrationPolicy(deps.db);
  if (regPolicy.mode === "invite_only") {
    throw new IdentityError(
      "INVITE_ONLY_REGISTRATION",
      403,
      `当前站点已开启仅邀请码注册，无法通过 ${label} OAuth 直接创建新账号；请使用邀请码注册后在设置中绑定`
    );
  }

  await assertEmailDomainAllowed(deps, pending.emailLower, {
    expectEmailAddress: true,
  });

  const existingLink = await deps.db
    .select({ accountId: oauthIdentities.accountId })
    .from(oauthIdentities)
    .where(
      and(
        eq(oauthIdentities.provider, provider),
        eq(oauthIdentities.providerUserId, providerUserId)
      )
    )
    .limit(1);
  if (existingLink[0]) {
    throw new IdentityError(
      "OAUTH_ALREADY_LINKED",
      409,
      `该 ${label} 账号已完成注册绑定，请直接重新登录`
    );
  }

  return finalizeNewOAuthAccount(deps, {
    provider,
    providerUserId,
    login: pending.login,
    emailLower: pending.emailLower,
    emailVerified: pending.emailVerified,
    remoteIp: input.remoteIp,
    userAgent: input.userAgent,
  });
}

export const completePendingGitHubOAuthSignup = completePendingOAuthSignup;

export async function reauthenticateWithPassword(
  deps: Pick<IdentityDeps, "db" | "redis">,
  input: { accountId: number; sessionPublicId: string; currentPassword: string }
): Promise<{ reauthenticated: true; ttlSeconds: number }> {
  const rows = await deps.db
    .select({ passwordHash: accounts.passwordHash, deletedAt: accounts.deletedAt })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
    .limit(1);

  const account = rows[0];
  if (!account || !account.passwordHash) {
    throw new IdentityError(
      "PASSWORD_NOT_SET",
      400,
      "当前账户尚未设置密码，请使用 GitHub 完成重新验证"
    );
  }

  const valid = await verifyPassword(input.currentPassword, account.passwordHash);
  if (!valid) {
    throw new IdentityError("INVALID_CREDENTIALS", 401, "当前密码校验未通过");
  }

  await markSessionReauthenticated(deps, input.sessionPublicId);
  return { reauthenticated: true, ttlSeconds: REAUTH_TTL_SECONDS };
}

export async function getAccountCredentialsSummary(
  deps: Pick<IdentityDeps, "db" | "redis">,
  input: { accountId: number; sessionPublicId: string }
): Promise<AccountCredentialsSummary> {
  const [acctRows, oauthRows, reauthenticated] = await Promise.all([
    deps.db
      .select({ passwordHash: accounts.passwordHash })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .limit(1),
    deps.db
      .select({
        provider: oauthIdentities.provider,
        providerLogin: oauthIdentities.providerLogin,
        providerEmail: oauthIdentities.providerEmail,
      })
      .from(oauthIdentities)
      .where(eq(oauthIdentities.accountId, input.accountId)),
    isSessionReauthenticated(deps, input.sessionPublicId),
  ]);

  const gh = oauthRows.find((r) => r.provider === "github");
  const gg = oauthRows.find((r) => r.provider === "google");
  return {
    hasPassword: Boolean(acctRows[0]?.passwordHash),
    github: gh
      ? {
          connected: true,
          login: gh.providerLogin,
          email: gh.providerEmail,
        }
      : null,
    google: gg
      ? {
          connected: true,
          login: gg.providerLogin,
          email: gg.providerEmail,
        }
      : null,
    reauthenticated,
  };
}

export async function setAccountPassword(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock" | "appUrl">,
  input: { accountId: number; sessionPublicId: string; newPassword: string }
): Promise<{ hasPassword: true }> {
  const reauthed = await isSessionReauthenticated(deps, input.sessionPublicId);
  if (!reauthed) {
    throw new IdentityError("REAUTH_REQUIRED", 403, "设置或修改密码前请先完成身份重新验证");
  }

  const password = assertValidPassword(input.newPassword);
  const passwordHash = await hashPassword(password);
  const now = (deps.clock ?? systemClock).now();
  const appUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");

  await deps.db.transaction(async (tx) => {
    const updated = await tx
      .update(accounts)
      .set({ passwordHash, updatedAt: now })
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .returning({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        emailLower: accounts.emailLower,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
      });

    const account = updated[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
    }

    if (
      account.emailLower &&
      (await isEmailDomainAllowed(
        { db: deps.db, redis: deps.redis, clock: deps.clock },
        account.emailLower,
        { expectEmailAddress: true }
      ))
    ) {
      await enqueueOutboxEvent(tx, {
        eventType: "identity.password.changed.v1",
        idempotencyKey: `pw-set:${account.publicId}:${now.getTime()}`,
        payload: {
          eventType: "identity.password.changed.v1",
          to: account.emailLower,
          recipientAccountId: account.id,
          locale: account.locale,
          timeZone: account.timeZone,
          variables: {
            username: account.username,
            changedAtFormatted: now.toISOString(),
            settingsSecurityUrl: `${appUrl}/settings`,
          },
        },
        clock: deps.clock,
      });
    }
  });

  return { hasPassword: true };
}

export async function unbindPasswordCredential(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock">,
  input: { accountId: number; sessionPublicId: string }
): Promise<{ hasPassword: false }> {
  const reauthed = await isSessionReauthenticated(deps, input.sessionPublicId);
  if (!reauthed) {
    throw new IdentityError("REAUTH_REQUIRED", 403, "解绑密码登录前请先完成身份重新验证");
  }

  const now = (deps.clock ?? systemClock).now();

  await deps.db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: accounts.id, passwordHash: accounts.passwordHash })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    const account = locked[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在");
    }
    if (!account.passwordHash) {
      throw new IdentityError("CREDENTIAL_NOT_BOUND", 404, "当前账户未配置密码登录方式");
    }

    const oauthRows = await tx
      .select({ id: oauthIdentities.id })
      .from(oauthIdentities)
      .where(eq(oauthIdentities.accountId, input.accountId));

    if (oauthRows.length === 0) {
      throw new IdentityError(
        "CANNOT_UNBIND_LAST_CREDENTIAL",
        409,
        "至少须保留一种登录方式，绑定 GitHub 后方可移除密码"
      );
    }

    await tx
      .update(accounts)
      .set({ passwordHash: null, updatedAt: now })
      .where(eq(accounts.id, input.accountId));
  });

  return { hasPassword: false };
}

export async function unbindOAuthCredential(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock" | "appUrl">,
  input: { provider: OAuthProvider; accountId: number; sessionPublicId: string }
): Promise<{ provider: OAuthProvider; disconnected: true }> {
  const label = providerLabel(input.provider);
  const reauthed = await isSessionReauthenticated(deps, input.sessionPublicId);
  if (!reauthed) {
    throw new IdentityError("REAUTH_REQUIRED", 403, `解绑 ${label} 前请先完成身份重新验证`);
  }

  const now = (deps.clock ?? systemClock).now();
  const appUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");

  await deps.db.transaction(async (tx) => {
    const locked = await tx
      .select({
        id: accounts.id,
        publicId: accounts.publicId,
        username: accounts.username,
        emailLower: accounts.emailLower,
        locale: accounts.locale,
        timeZone: accounts.timeZone,
        passwordHash: accounts.passwordHash,
      })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
      .for("update")
      .limit(1);

    const account = locked[0];
    if (!account) {
      throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在");
    }

    const oauthRows = await tx
      .select({
        id: oauthIdentities.id,
        providerLogin: oauthIdentities.providerLogin,
        providerEmail: oauthIdentities.providerEmail,
      })
      .from(oauthIdentities)
      .where(
        and(
          eq(oauthIdentities.accountId, input.accountId),
          eq(oauthIdentities.provider, input.provider)
        )
      );

    if (oauthRows.length === 0) {
      throw new IdentityError("CREDENTIAL_NOT_BOUND", 404, `当前账户未绑定 ${label}`);
    }

    const otherOAuthRows = await tx
      .select({ id: oauthIdentities.id })
      .from(oauthIdentities)
      .where(
        and(
          eq(oauthIdentities.accountId, input.accountId),
          ne(oauthIdentities.provider, input.provider)
        )
      );

    if (!account.passwordHash && otherOAuthRows.length === 0) {
      throw new IdentityError(
        "CANNOT_UNBIND_LAST_CREDENTIAL",
        409,
        `至少须保留一种登录方式，请先设置密码或绑定其他第三方账号后再解绑 ${label}`
      );
    }

    await tx
      .delete(oauthIdentities)
      .where(
        and(
          eq(oauthIdentities.accountId, input.accountId),
          eq(oauthIdentities.provider, input.provider)
        )
      );

    if (
      account.emailLower &&
      (await isEmailDomainAllowed(
        { db: deps.db, redis: deps.redis, clock: deps.clock },
        account.emailLower,
        { expectEmailAddress: true }
      ))
    ) {
      const unboundEventType =
        input.provider === "google"
          ? "identity.oauth_google.unbound.v1"
          : "identity.oauth_github.unbound.v1";
      const vars =
        input.provider === "google"
          ? {
              username: account.username,
              googleAccountLabel: oauthRows[0]!.providerEmail ?? oauthRows[0]!.providerLogin,
              unboundAtFormatted: now.toISOString(),
              securityUrl: `${appUrl}/settings`,
            }
          : {
              username: account.username,
              githubLogin: oauthRows[0]!.providerLogin,
              unboundAtFormatted: now.toISOString(),
              securityUrl: `${appUrl}/settings`,
            };

      await enqueueOutboxEvent(tx, {
        eventType: unboundEventType,
        idempotencyKey: `oauth-unbound:${input.provider}:${account.publicId}:${now.getTime()}`,
        payload: {
          eventType: unboundEventType,
          to: account.emailLower,
          recipientAccountId: account.id,
          locale: account.locale,
          timeZone: account.timeZone,
          variables: vars,
        },
        clock: deps.clock,
      });
    }
  });

  return { provider: input.provider, disconnected: true };
}

export async function unbindGitHubCredential(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock" | "appUrl">,
  input: { accountId: number; sessionPublicId: string }
): Promise<{ githubConnected: false }> {
  await unbindOAuthCredential(deps, { ...input, provider: "github" });
  return { githubConnected: false };
}

export async function unbindGoogleCredential(
  deps: Pick<IdentityDeps, "db" | "redis" | "clock" | "appUrl">,
  input: { accountId: number; sessionPublicId: string }
): Promise<{ googleConnected: false }> {
  await unbindOAuthCredential(deps, { ...input, provider: "google" });
  return { googleConnected: false };
}
