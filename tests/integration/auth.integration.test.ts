import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  confirmPasswordReset,
  getSessionContext,
  IdentityError,
  listActiveSessions,
  loginWithPassword,
  logoutSession,
  registerWithEmail,
  requestPasswordReset,
  revokeSingleSession,
  type IdentityDeps,
} from "@/modules/identity";
import { accounts, authTokens } from "@/modules/identity/schema";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { hashSecretToken } from "@/shared/security";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

describe("T03 认证、Session 即时吊销与限流真实 PG/Redis 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  const makeDeps = (): IdentityDeps => ({
    db,
    redis,
    mailAdapter,
    turnstileAdapter,
    appUrl: "http://127.0.0.1:3000",
  });

  async function cleanup() {
    mailAdapter.clear();
    turnstileAdapter.setForceFailAll(false);
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't03_%'");
    const patternKeys = [
      ...(await redis.keys("*10.0.*")),
      ...(await redis.keys("*t03_*")),
    ];
    if (patternKeys.length > 0) {
      await redis.del(...patternKeys);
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

  it("注册应校验 Turnstile 与用户名、存储哈希令牌、发送验证邮件并创建未验证会话", async () => {
    const deps = makeDeps();

    await expect(
      registerWithEmail(deps, {
        email: "t03_a@example.com",
        username: "t03_user_a",
        password: "Password123!",
        turnstileToken: "invalid-token",
        remoteIp: "10.0.0.1",
      })
    ).rejects.toMatchObject({ code: "TURNSTILE_FAILED", status: 400 });

    await expect(
      registerWithEmail(deps, {
        email: "t03_a@example.com",
        username: "t03_bad-name!",
        password: "Password123!",
        turnstileToken: "ok-token",
        remoteIp: "10.0.0.1",
      })
    ).rejects.toMatchObject({ code: "INVALID_USERNAME", status: 400 });

    const reg = await registerWithEmail(deps, {
      email: "t03_a@example.com",
      username: "t03_user_a",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.0.0.2",
    });

    expect(reg.user.publicId).toHaveLength(12);
    expect(reg.user.emailVerified).toBe(false);
    expect(reg.user.trustLevel).toBe(0);
    expect(mailAdapter.sentMessages).toHaveLength(1);
    const mail = mailAdapter.sentMessages[0]!;
    expect(mail.to).toBe("t03_a@example.com");
    expect(mail.text).toContain("/verify-email?token=");

    const match = /token=([A-Za-z0-9_-]+)/.exec(mail.text);
    expect(match?.[1]).toBeTruthy();
    const rawVerifyToken = decodeURIComponent(match![1]!);

    const tokenRows = await db
      .select()
      .from(authTokens)
      .where(eq(authTokens.tokenHash, hashSecretToken(rawVerifyToken)));
    expect(tokenRows).toHaveLength(1);
    expect(tokenRows[0]?.purpose).toBe("email_verification");

    const ctx = await getSessionContext(deps, reg.rawToken);
    expect(ctx?.user.username).toBe("t03_user_a");
  });

  it("登录防枚举报错应一致，且单会话吊销与登出应立刻清除 Redis 缓存使旧 Token 失效", async () => {
    const deps = makeDeps();
    await registerWithEmail(deps, {
      email: "t03_login@example.com",
      username: "t03_login_u",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.0.1.1",
    });

    let errUnknown: unknown;
    let errWrongPass: unknown;
    try {
      await loginWithPassword(deps, {
        email: "t03_nonexistent@example.com",
        password: "Password123!",
        remoteIp: "10.0.1.2",
      });
    } catch (e) {
      errUnknown = e;
    }

    try {
      await loginWithPassword(deps, {
        email: "t03_login@example.com",
        password: "WrongPassword!",
        remoteIp: "10.0.1.3",
      });
    } catch (e) {
      errWrongPass = e;
    }

    expect(errUnknown).toBeInstanceOf(IdentityError);
    expect(errWrongPass).toBeInstanceOf(IdentityError);
    expect((errUnknown as IdentityError).message).toBe((errWrongPass as IdentityError).message);

    const s1 = await loginWithPassword(deps, {
      email: "t03_login@example.com",
      password: "Password123!",
      remoteIp: "10.0.1.4",
    });
    const s2 = await loginWithPassword(deps, {
      email: "t03_login@example.com",
      password: "Password123!",
      remoteIp: "10.0.1.5",
    });

    const ctx1 = await getSessionContext(deps, s1.rawToken);
    const ctx2 = await getSessionContext(deps, s2.rawToken);
    expect(ctx1).not.toBeNull();
    expect(ctx2).not.toBeNull();

    const active = await listActiveSessions(deps, ctx1!.accountId, ctx1!.tokenHash);
    expect(active.length).toBeGreaterThanOrEqual(2);

    const revoked = await revokeSingleSession(deps, {
      accountId: ctx1!.accountId,
      sessionPublicId: s2.sessionPublicId,
    });
    expect(revoked).toBe(true);
    expect(await getSessionContext(deps, s2.rawToken)).toBeNull();
    expect(await getSessionContext(deps, s1.rawToken)).not.toBeNull();

    expect(await logoutSession(deps, s1.rawToken)).toBe(true);
    expect(await getSessionContext(deps, s1.rawToken)).toBeNull();
  });

  it("未验证邮箱申请重置应静默返回成功不发信；已验证邮箱一次性重置后所有历史会话立即失效", async () => {
    const deps = makeDeps();
    const reg = await registerWithEmail(deps, {
      email: "t03_reset@example.com",
      username: "t03_reset_u",
      password: "OldPassword123!",
      turnstileToken: "ok-token",
      remoteIp: "10.0.2.1",
    });
    mailAdapter.clear();

    const unverifiedRes = await requestPasswordReset(deps, {
      email: "t03_reset@example.com",
      remoteIp: "10.0.2.2",
    });
    expect(unverifiedRes.accepted).toBe(true);
    expect(mailAdapter.sentMessages).toHaveLength(0);

    // 清理邮件冷却并标记账户邮箱已验证（完整邮箱验证流在 T04 实现）
    await redis.del("cooldown:auth:pwreset:email:t03_reset@example.com");
    await db
      .update(accounts)
      .set({ emailVerifiedAt: new Date() })
      .where(eq(accounts.publicId, reg.user.publicId));

    const extraSession = await loginWithPassword(deps, {
      email: "t03_reset@example.com",
      password: "OldPassword123!",
      remoteIp: "10.0.2.3",
    });

    const verifiedRes = await requestPasswordReset(deps, {
      email: "t03_reset@example.com",
      remoteIp: "10.0.2.4",
    });
    expect(verifiedRes.accepted).toBe(true);
    expect(mailAdapter.sentMessages).toHaveLength(1);

    const resetLinkMatch = /token=([A-Za-z0-9_-]+)/.exec(mailAdapter.sentMessages[0]!.text);
    const rawResetToken = decodeURIComponent(resetLinkMatch![1]!);

    const confirmRes = await confirmPasswordReset(deps, {
      token: rawResetToken,
      newPassword: "NewStrongPassword!2026",
    });
    expect(confirmRes.revokedSessions).toBeGreaterThanOrEqual(2);

    // 一次性 Token 不可重复使用
    await expect(
      confirmPasswordReset(deps, {
        token: rawResetToken,
        newPassword: "AnotherPassword!2026",
      })
    ).rejects.toMatchObject({ code: "INVALID_OR_EXPIRED_TOKEN", status: 400 });

    // 所有历史会话立即失效
    expect(await getSessionContext(deps, reg.rawToken)).toBeNull();
    expect(await getSessionContext(deps, extraSession.rawToken)).toBeNull();

    // 旧密码失效，新密码可正常登录
    await expect(
      loginWithPassword(deps, {
        email: "t03_reset@example.com",
        password: "OldPassword123!",
        remoteIp: "10.0.2.5",
      })
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS", status: 401 });

    const freshLogin = await loginWithPassword(deps, {
      email: "t03_reset@example.com",
      password: "NewStrongPassword!2026",
      remoteIp: "10.0.2.6",
    });
    expect(freshLogin.user.publicId).toBe(reg.user.publicId);
  });

  it("连续失败登录应触发 Redis 限流保护", async () => {
    const deps = makeDeps();
    for (let i = 0; i < 10; i++) {
      await expect(
        loginWithPassword(deps, {
          email: "t03_ratelimit@example.com",
          password: "wrong",
          remoteIp: "10.0.9.9",
        })
      ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS", status: 401 });
    }

    await expect(
      loginWithPassword(deps, {
        email: "t03_ratelimit@example.com",
        password: "wrong",
        remoteIp: "10.0.9.9",
      })
    ).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });
  });
});
