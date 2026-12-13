import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  changeUsername,
  confirmEmailChange,
  deleteAccount,
  getSessionContext,
  loginWithPassword,
  reauthenticateWithPassword,
  registerWithEmail,
  requestEmailChange,
  resolveMentions,
  resolvePublicProfileByUsername,
  verifyEmailWithToken,
  type IdentityDeps,
} from "@/modules/identity";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractToken(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error(`Token missing in mail text: ${text}`);
  return decodeURIComponent(m[1]);
}

describe("T06 换绑邮箱、改名 180 天冷却与账号注销生命周期真实 PG/Redis 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();
  const clock = new FakeClock(new Date("2026-01-01T00:00:00.000Z"));

  const makeDeps = (): IdentityDeps => ({
    db,
    redis,
    mailAdapter,
    turnstileAdapter,
    clock,
    appUrl: "http://127.0.0.1:3000",
  });

  async function cleanup() {
    mailAdapter.clear();
    clock.setNow(new Date("2026-01-01T00:00:00.000Z"));
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 't06_%' OR email_lower LIKE 't06_%'"
    );
    const keys = [
      ...(await redis.keys("*10.60.*")),
      ...(await redis.keys("*t06_*")),
      ...(await redis.keys("cooldown:auth:email-change:*")),
      ...(await redis.keys("rl:auth:email-change:*")),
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

  it("换绑邮箱未确认前旧邮箱与当前会话保持有效，确认后原子切换", async () => {
    const deps = makeDeps();
    const reg = await registerWithEmail(deps, {
      email: "t06_old@example.com",
      username: "t06_email_u",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.60.0.1",
    });
    await verifyEmailWithToken(deps, {
      token: extractToken(mailAdapter.sentMessages[0]!.text),
    });
    const ctx = (await getSessionContext(deps, reg.rawToken))!;

    // 未重验证时拒绝发起换绑
    await expect(
      requestEmailChange(deps, {
        accountId: ctx.accountId,
        sessionPublicId: ctx.sessionPublicId,
        newEmail: "t06_new@example.com",
        remoteIp: "10.60.0.2",
      })
    ).rejects.toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });

    await reauthenticateWithPassword(deps, {
      accountId: ctx.accountId,
      sessionPublicId: ctx.sessionPublicId,
      currentPassword: "Password123!",
    });

    const reqRes = await requestEmailChange(deps, {
      accountId: ctx.accountId,
      sessionPublicId: ctx.sessionPublicId,
      newEmail: "t06_new@example.com",
      remoteIp: "10.60.0.2",
    });
    expect(reqRes.sent).toBe(true);
    const changeToken = extractToken(mailAdapter.sentMessages[1]!.text);

    // 确认前：旧邮箱仍可登录，当前会话保持有效，新邮箱暂不可登录
    const oldLogin = await loginWithPassword(deps, {
      email: "t06_old@example.com",
      password: "Password123!",
      remoteIp: "10.60.0.3",
    });
    expect(oldLogin.user.publicId).toBe(reg.user.publicId);
    expect(await getSessionContext(deps, reg.rawToken)).not.toBeNull();

    // 确认换绑：主邮箱原子切换
    const confirmRes = await confirmEmailChange(deps, { token: changeToken });
    expect(confirmRes.email).toBe("t06_new@example.com");

    // Token 不可重复使用
    await expect(confirmEmailChange(deps, { token: changeToken })).rejects.toMatchObject({
      code: "INVALID_OR_EXPIRED_TOKEN",
      status: 400,
    });

    // 新邮箱可登录，旧邮箱不可登录
    const newLogin = await loginWithPassword(deps, {
      email: "t06_new@example.com",
      password: "Password123!",
      remoteIp: "10.60.0.4",
    });
    expect(newLogin.user.publicId).toBe(reg.user.publicId);

    await expect(
      loginWithPassword(deps, {
        email: "t06_old@example.com",
        password: "Password123!",
        remoteIp: "10.60.0.5",
      })
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS", status: 401 });
  });

  it("改名应遵守 180 天冷却期、记录历史别名支持重定向与批量 @提及，注销后释放邮箱并永久保留用户名", async () => {
    const deps = makeDeps();
    const reg = await registerWithEmail(deps, {
      email: "t06_life@example.com",
      username: "t06_alpha",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.60.1.1",
    });
    await verifyEmailWithToken(deps, {
      token: extractToken(mailAdapter.sentMessages[0]!.text),
    });
    const ctx = (await getSessionContext(deps, reg.rawToken))!;

    // 首次改名 t06_alpha -> t06_beta
    const r1 = await changeUsername(deps, {
      accountId: ctx.accountId,
      newUsername: "t06_beta",
    });
    expect(r1.username).toBe("t06_beta");
    expect(r1.previousUsername).toBe("t06_alpha");

    // 179 天内禁止再次改名
    clock.advanceBy(179 * 24 * 60 * 60 * 1000);
    await expect(
      changeUsername(deps, { accountId: ctx.accountId, newUsername: "t06_gamma" })
    ).rejects.toMatchObject({ code: "USERNAME_CHANGE_COOLDOWN", status: 429 });

    // 推进至第 181 天后允许再次改名 t06_beta -> t06_gamma
    clock.advanceBy(2 * 24 * 60 * 60 * 1000);
    const r2 = await changeUsername(deps, {
      accountId: ctx.accountId,
      newUsername: "t06_gamma",
    });
    expect(r2.username).toBe("t06_gamma");

    // 公开主页与历史别名重定向解析 + 批量 @提及
    const alphaProfile = await resolvePublicProfileByUsername(db, "t06_alpha");
    expect(alphaProfile).toEqual({ kind: "alias_redirect", canonicalUsername: "t06_gamma" });
    const betaProfile = await resolvePublicProfileByUsername(db, "t06_beta");
    expect(betaProfile).toEqual({ kind: "alias_redirect", canonicalUsername: "t06_gamma" });
    const gammaProfile = await resolvePublicProfileByUsername(db, "t06_gamma");
    expect(gammaProfile.kind).toBe("active");

    const mentions = await resolveMentions(db, ["t06_alpha", "t06_beta", "t06_gamma", "no_one"]);
    expect(mentions.get("t06_alpha")?.username).toBe("t06_gamma");
    expect(mentions.get("t06_beta")?.username).toBe("t06_gamma");
    expect(mentions.get("t06_gamma")?.publicId).toBe(reg.user.publicId);
    expect(mentions.has("no_one")).toBe(false);

    // 注册第二个普通账号验证抢注保护
    const reg2 = await registerWithEmail(deps, {
      email: "t06_other@example.com",
      username: "t06_other",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.60.1.2",
    });
    await verifyEmailWithToken(deps, {
      token: extractToken(mailAdapter.sentMessages[1]!.text),
    });
    const ctx2 = (await getSessionContext(deps, reg2.rawToken))!;

    // 重验证后执行账号注销
    await reauthenticateWithPassword(deps, {
      accountId: ctx.accountId,
      sessionPublicId: ctx.sessionPublicId,
      currentPassword: "Password123!",
    });
    const delRes = await deleteAccount(deps, {
      accountId: ctx.accountId,
      sessionPublicId: ctx.sessionPublicId,
    });
    expect(delRes.deleted).toBe(true);
    expect(delRes.revokedSessions).toBeGreaterThanOrEqual(1);

    // 注销后会话立刻失效，公开页展示匿名已注销
    expect(await getSessionContext(deps, reg.rawToken)).toBeNull();
    expect(await resolvePublicProfileByUsername(db, "t06_gamma")).toMatchObject({
      kind: "deleted",
      profile: { displayName: "已注销用户", status: "deleted" },
    });

    // 其他用户无论通过改名还是新注册均无法抢注原用户名或任何历史曾用名
    for (const reserved of ["t06_alpha", "t06_beta", "t06_gamma"]) {
      await expect(
        changeUsername(deps, { accountId: ctx2.accountId, newUsername: reserved })
      ).rejects.toMatchObject({ code: "USERNAME_TAKEN", status: 409 });

      await expect(
        registerWithEmail(deps, {
          email: `hijack_${reserved}@example.com`,
          username: reserved,
          password: "Password123!",
          turnstileToken: "ok-token",
          remoteIp: "10.60.1.3",
        })
      ).rejects.toMatchObject({ code: "USERNAME_TAKEN", status: 409 });
    }

    // 注销账户释放的原邮箱在冷却期结束后可用于重新注册，且必须重新验证并从 TL0 起步
    await redis.del("cooldown:auth:register:email:t06_life@example.com");
    mailAdapter.clear();
    const reReg = await registerWithEmail(deps, {
      email: "t06_life@example.com",
      username: "t06_reborn_u",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.60.1.4",
    });
    expect(reReg.user.emailVerified).toBe(false);
    expect(reReg.user.trustLevel).toBe(0);
    expect(reReg.user.publicId).not.toBe(reg.user.publicId);

    const verifiedReborn = await verifyEmailWithToken(deps, {
      token: extractToken(mailAdapter.sentMessages[0]!.text),
    });
    expect(verifiedReborn.user.emailVerified).toBe(true);
    expect(verifiedReborn.user.trustLevel).toBe(0);
  });
});
