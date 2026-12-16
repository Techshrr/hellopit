import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  completePendingGitHubOAuthSignup,
  completePendingOAuthSignup,
  getAccountCredentialsSummary,
  getSessionContext,
  handleGitHubOAuthCallback,
  handleGoogleOAuthCallback,
  reauthenticateWithPassword,
  registerWithEmail,
  resolveViewerAccess,
  setAccountPassword,
  startGitHubOAuthFlow,
  startGoogleOAuthFlow,
  unbindGitHubCredential,
  unbindGoogleCredential,
  unbindPasswordCredential,
  verifyEmailWithToken,
  type IdentityOAuthDeps,
} from "@/modules/identity";
import {
  FakeGitHubOAuthAdapter,
  FakeGoogleOAuthAdapter,
  FakeMailAdapter,
  FakeTurnstileAdapter,
} from "@/shared/adapters";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("Token missing in email");
  return decodeURIComponent(m[1]);
}

describe("T05 GitHub OAuth、防接管与双轨凭据绑定解绑 PG/Redis 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const githubOAuthAdapter = new FakeGitHubOAuthAdapter();
  const googleOAuthAdapter = new FakeGoogleOAuthAdapter();

  const makeDeps = (): IdentityOAuthDeps => ({
    db,
    redis,
    mailAdapter,
    turnstileAdapter,
    githubOAuthAdapter,
    googleOAuthAdapter,
    appUrl: "http://127.0.0.1:3000",
  });

  async function cleanup() {
    mailAdapter.clear();
    githubOAuthAdapter.clear();
    googleOAuthAdapter.clear();
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't05_%' OR email_lower LIKE 't05_%'");
    await pool.query("DELETE FROM outbox_events WHERE payload->>'to' LIKE 't05_%'");
    const keys = [
      ...(await redis.keys("*10.50.*")),
      ...(await redis.keys("*t05_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
  });

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("GitHub 已验证邮箱应直接激活 TL0 Member，未验证邮箱应进入受限状态，且 State/Flow 篡改或重放被拒绝", async () => {
    const deps = makeDeps();

    // Case 1: 确认已验证邮箱 -> 直接激活 TL0
    const flow1 = await startGitHubOAuthFlow(deps, { intent: "login" });
    githubOAuthAdapter.registerCode("gh-code-verified", {
      githubUserId: "gh_t05_1001",
      login: "t05_verified-gh",
      email: "t05_gh_verified@example.com",
      emailVerified: true,
    });

    // Flow Secret 不匹配必须拒绝（但保留防重放安全逻辑：State 已被消费）
    await expect(
      handleGitHubOAuthCallback(deps, {
        state: flow1.state,
        code: "gh-code-verified",
        flowSecret: "wrong-flow-secret",
        remoteIp: "10.50.0.1",
      })
    ).rejects.toMatchObject({ code: "OAUTH_FLOW_COOKIE_MISMATCH", status: 400 });

    // 重放刚才的 state 同样拒绝
    await expect(
      handleGitHubOAuthCallback(deps, {
        state: flow1.state,
        code: "gh-code-verified",
        flowSecret: flow1.flowSecret,
        remoteIp: "10.50.0.1",
      })
    ).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID", status: 400 });

    // 正常完成 State + FlowSecret 校验 -> 首次注册先进入 pending_signup，未确认协议禁止建号
    const flow1b = await startGitHubOAuthFlow(deps, { intent: "login" });
    const pendingVerified = await handleGitHubOAuthCallback(deps, {
      state: flow1b.state,
      code: "gh-code-verified",
      flowSecret: flow1b.flowSecret,
      remoteIp: "10.50.0.1",
    });
    expect(pendingVerified.intent).toBe("pending_signup");
    if (pendingVerified.intent !== "pending_signup") throw new Error("unreachable");

    await expect(
      completePendingGitHubOAuthSignup(deps, {
        pendingToken: pendingVerified.pendingToken,
        legalConsentAccepted: false,
        remoteIp: "10.50.0.1",
      })
    ).rejects.toMatchObject({ code: "LEGAL_CONSENT_REQUIRED", status: 400 });

    const loginVerified = await completePendingGitHubOAuthSignup(deps, {
      pendingToken: pendingVerified.pendingToken,
      legalConsentAccepted: true,
      remoteIp: "10.50.0.1",
    });
    expect(loginVerified.intent).toBe("login");
    expect(loginVerified.user.emailVerified).toBe(true);
    expect(loginVerified.user.trustLevel).toBe(0);
    expect((await resolveViewerAccess(deps, loginVerified.rawToken)).state).toBe("verified");

    // Case 2: 未确认已验证邮箱 -> 同意协议建号后处于 unverified 受限门禁状态，直至完成邮箱验证
    const flow2 = await startGitHubOAuthFlow(deps, { intent: "login" });
    githubOAuthAdapter.registerCode("gh-code-unverified", {
      githubUserId: "gh_t05_1002",
      login: "t05_unverified_gh",
      email: "t05_gh_unverified@example.com",
      emailVerified: false,
    });

    const loginUnverified = await handleGitHubOAuthCallback(deps, {
      state: flow2.state,
      code: "gh-code-unverified",
      flowSecret: flow2.flowSecret,
      legalConsentAccepted: true,
      remoteIp: "10.50.0.2",
    });
    expect(loginUnverified.intent).toBe("login");
    if (loginUnverified.intent !== "login") throw new Error("unreachable");
    expect(loginUnverified.user.emailVerified).toBe(false);
    expect((await resolveViewerAccess(deps, loginUnverified.rawToken)).state).toBe("unverified");

    const verifyToken = extractToken(mailAdapter.sentMessages[0]!.text);
    const verifiedRes = await verifyEmailWithToken(deps, { token: verifyToken });
    expect(verifiedRes.user.emailVerified).toBe(true);
    expect(verifiedRes.user.trustLevel).toBe(0);
  });

  it("GitHub OAuth 遇到同邮箱但未验证的本地账号时必须拒绝静默合并或接管", async () => {
    const deps = makeDeps();
    await registerWithEmail(deps, {
      email: "t05_victim@example.com",
      username: "t05_victim_u",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.50.1.1",
    });

    const flow = await startGitHubOAuthFlow(deps, { intent: "login" });
    githubOAuthAdapter.registerCode("gh-code-takeover", {
      githubUserId: "gh_t05_9999",
      login: "t05_attacker",
      email: "t05_victim@example.com",
      emailVerified: true,
    });

    await expect(
      handleGitHubOAuthCallback(deps, {
        state: flow.state,
        code: "gh-code-takeover",
        flowSecret: flow.flowSecret,
        remoteIp: "10.50.1.2",
      })
    ).rejects.toMatchObject({ code: "OAUTH_EMAIL_TAKEOVER_BLOCKED", status: 409 });
  });

  it("绑定/解绑凭据必须先重验证，且阻止解绑最后一种可用登录方式", async () => {
    const deps = makeDeps();
    const reg = await registerWithEmail(deps, {
      email: "t05_dual@example.com",
      username: "t05_dual_u",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.50.2.1",
    });
    const verifyTok = extractToken(mailAdapter.sentMessages[0]!.text);
    await verifyEmailWithToken(deps, { token: verifyTok });

    const ctx = await getSessionContext(deps, reg.rawToken);
    if (!ctx) throw new Error("Expected active session");

    // 未重验证时：发起 bind OAuth 或尝试移除密码均返回 403 REAUTH_REQUIRED
    await expect(
      startGitHubOAuthFlow(deps, { intent: "bind", currentSession: ctx })
    ).rejects.toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });

    await expect(
      unbindPasswordCredential(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
      })
    ).rejects.toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });

    // 完成密码重验证
    await reauthenticateWithPassword(deps, {
      accountId: ctx.accountId,
      sessionPublicId: ctx.sessionPublicId,
      currentPassword: "Password123!",
    });

    // 仅剩密码一种方式时尝试解绑密码 -> 被拒绝（409 CANNOT_UNBIND_LAST_CREDENTIAL）
    await expect(
      unbindPasswordCredential(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
      })
    ).rejects.toMatchObject({ code: "CANNOT_UNBIND_LAST_CREDENTIAL", status: 409 });

    // 绑定 GitHub
    const bindFlow = await startGitHubOAuthFlow(deps, {
      intent: "bind",
      currentSession: ctx,
    });
    githubOAuthAdapter.registerCode("gh-code-bind", {
      githubUserId: "gh_t05_bind_1",
      login: "t05_bound_login",
      email: "t05_bound@example.com",
      emailVerified: true,
    });
    const bindRes = await handleGitHubOAuthCallback(deps, {
      state: bindFlow.state,
      code: "gh-code-bind",
      flowSecret: bindFlow.flowSecret,
      currentSession: ctx,
      remoteIp: "10.50.2.2",
    });
    expect(bindRes).toMatchObject({ intent: "bind", githubLogin: "t05_bound_login" });

    // 双凭据存在时允许移除密码
    await expect(
      unbindPasswordCredential(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
      })
    ).resolves.toEqual({ hasPassword: false });

    // 现在仅剩 GitHub 一项凭据，尝试解绑 GitHub -> 被拒绝（409 CANNOT_UNBIND_LAST_CREDENTIAL）
    await expect(
      unbindGitHubCredential(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
      })
    ).rejects.toMatchObject({ code: "CANNOT_UNBIND_LAST_CREDENTIAL", status: 409 });

    // 重新设置密码后即可成功解绑 GitHub
    await setAccountPassword(deps, {
      accountId: ctx.accountId,
      sessionPublicId: ctx.sessionPublicId,
      newPassword: "NewDualPassword!2026",
    });
    await expect(
      unbindGitHubCredential(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
      })
    ).resolves.toEqual({ githubConnected: false });
  });

  it("Google OAuth 应支持首次注册协议确认、跨通道 State 防混淆以及三凭据（密码/GitHub/Google）绑定解绑保护", async () => {
    const deps = makeDeps();

    // 1. 跨 Provider State 防混淆：Google 发起的 state 禁止投递给 GitHub 回调
    const gFlow = await startGoogleOAuthFlow(deps, { intent: "login" });
    googleOAuthAdapter.registerCode("gg-code-1", {
      googleUserId: "gg_sub_t05_1",
      login: "t05_gg_user",
      email: "t05_gg_user@example.com",
      emailVerified: true,
    });
    await expect(
      handleGitHubOAuthCallback(deps, {
        state: gFlow.state,
        code: "gg-code-1",
        flowSecret: gFlow.flowSecret,
        remoteIp: "10.50.3.1",
      })
    ).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID", status: 400 });

    // 2. 正常完成 Google 首次回调 -> 进入 pending_signup，未确认协议不落库账号
    const gFlow2 = await startGoogleOAuthFlow(deps, { intent: "login" });
    const pending = await handleGoogleOAuthCallback(deps, {
      state: gFlow2.state,
      code: "gg-code-1",
      flowSecret: gFlow2.flowSecret,
      remoteIp: "10.50.3.1",
    });
    expect(pending.intent).toBe("pending_signup");
    if (pending.intent !== "pending_signup") throw new Error("unreachable");
    expect(pending.preview).toMatchObject({
      provider: "google",
      email: "t05_gg_user@example.com",
      emailVerified: true,
    });

    const completed = await completePendingOAuthSignup(deps, {
      pendingToken: pending.pendingToken,
      legalConsentAccepted: true,
      remoteIp: "10.50.3.1",
    });
    expect(completed.created).toBe(true);
    expect(completed.user.emailVerified).toBe(true);
    expect(completed.user.trustLevel).toBe(0);

    const ctx = await getSessionContext(deps, completed.rawToken);
    if (!ctx) throw new Error("Expected active Google session");

    // 3. 仅有 Google 一种登录方式时：完成 Google 重验证后也禁止解绑唯一凭据
    const reauthFlow = await startGoogleOAuthFlow(deps, { intent: "reauth", currentSession: ctx });
    const reauthRes = await handleGoogleOAuthCallback(deps, {
      state: reauthFlow.state,
      code: "gg-code-1",
      flowSecret: reauthFlow.flowSecret,
      currentSession: ctx,
      remoteIp: "10.50.3.2",
    });
    expect(reauthRes).toEqual({ intent: "reauth", reauthenticated: true });

    await expect(
      unbindGoogleCredential(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
      })
    ).rejects.toMatchObject({ code: "CANNOT_UNBIND_LAST_CREDENTIAL", status: 409 });

    // 4. 绑定 GitHub 后存在两种方式（GitHub + Google），允许解绑 Google 且发出安全通知邮件
    const bindGhFlow = await startGitHubOAuthFlow(deps, { intent: "bind", currentSession: ctx });
    githubOAuthAdapter.registerCode("gh-code-for-gg", {
      githubUserId: "gh_t05_for_gg_1",
      login: "t05_gh_linked",
      email: "t05_gh_linked@example.com",
      emailVerified: true,
    });
    await handleGitHubOAuthCallback(deps, {
      state: bindGhFlow.state,
      code: "gh-code-for-gg",
      flowSecret: bindGhFlow.flowSecret,
      currentSession: ctx,
      remoteIp: "10.50.3.2",
    });

    const summaryBefore = await getAccountCredentialsSummary(deps, {
      accountId: ctx.accountId,
      sessionPublicId: ctx.sessionPublicId,
    });
    expect(summaryBefore.hasPassword).toBe(false);
    expect(summaryBefore.github?.connected).toBe(true);
    expect(summaryBefore.google?.connected).toBe(true);

    await expect(
      unbindGoogleCredential(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
      })
    ).resolves.toEqual({ googleConnected: false });

    const outboxRes = await pool.query<{ event_type: string }>(
      "SELECT event_type FROM outbox_events WHERE payload->>'recipientAccountId' = $1 AND event_type IN ('identity.oauth_github.bound.v1', 'identity.oauth_google.unbound.v1') ORDER BY id ASC",
      [String(ctx.accountId)]
    );
    expect(outboxRes.rows.map((r) => r.event_type)).toEqual([
      "identity.oauth_github.bound.v1",
      "identity.oauth_google.unbound.v1",
    ]);
  });
});
