import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  registerWithEmail,
  resendVerificationEmail,
  resolveViewerAccess,
  verifyEmailWithToken,
  type IdentityDeps,
} from "@/modules/identity";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractTokenFromMail(text: string): string {
  const match = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!match?.[1]) {
    throw new Error(`Failed to extract token from mail text: ${text}`);
  }
  return decodeURIComponent(match[1]);
}

describe("T04 邮箱验证门禁、重发冷却与三态解析真实 PG/Redis 集成测试", () => {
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
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 't04_%'");
    const keys = [
      ...(await redis.keys("*10.40.*")),
      ...(await redis.keys("*t04_*")),
      ...(await redis.keys("cooldown:auth:resend-verify:*")),
      ...(await redis.keys("rl:auth:resend-verify:*")),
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

  it("重发验证邮件应带冷却限流且使旧 Token 失效，激活后账户进入 TL0 正式 Member 状态", async () => {
    const deps = makeDeps();
    const reg = await registerWithEmail(deps, {
      email: "t04_u1@example.com",
      username: "t04_user_one",
      password: "Password123!",
      turnstileToken: "ok-token",
      remoteIp: "10.40.0.1",
    });

    const firstToken = extractTokenFromMail(mailAdapter.sentMessages[0]!.text);

    // 初始会话应解析为 unverified
    const beforeVerifyAccess = await resolveViewerAccess(deps, reg.rawToken);
    expect(beforeVerifyAccess.state).toBe("unverified");
    expect(await resolveViewerAccess(deps, undefined)).toEqual({ state: "anonymous" });

    // 重发验证邮件成功，紧接着第二次重发应命中 60s 冷却
    expect(beforeVerifyAccess.state === "unverified").toBe(true);
    if (beforeVerifyAccess.state !== "unverified") throw new Error("unreachable");

    const resendRes = await resendVerificationEmail(deps, {
      accountId: beforeVerifyAccess.auth.accountId,
      remoteIp: "10.40.0.2",
    });
    expect(resendRes.sent).toBe(true);
    expect(mailAdapter.sentMessages).toHaveLength(2);
    const secondToken = extractTokenFromMail(mailAdapter.sentMessages[1]!.text);

    await expect(
      resendVerificationEmail(deps, {
        accountId: beforeVerifyAccess.auth.accountId,
        remoteIp: "10.40.0.2",
      })
    ).rejects.toMatchObject({ code: "MAIL_COOLDOWN", status: 429 });

    // 旧验证 Token 已作废，不得激活账户
    await expect(verifyEmailWithToken(deps, { token: firstToken })).rejects.toMatchObject({
      code: "INVALID_OR_EXPIRED_TOKEN",
      status: 400,
    });

    // 新验证 Token 成功激活，账户默认 TL0
    const verifyRes = await verifyEmailWithToken(deps, { token: secondToken });
    expect(verifyRes.user.emailVerified).toBe(true);
    expect(verifyRes.user.trustLevel).toBe(0);

    // 同一 Token 不允许二次消费
    await expect(verifyEmailWithToken(deps, { token: secondToken })).rejects.toMatchObject({
      code: "INVALID_OR_EXPIRED_TOKEN",
      status: 400,
    });

    // 已持有会话立即可解析为 verified 正式 Member
    const afterVerifyAccess = await resolveViewerAccess(deps, reg.rawToken);
    expect(afterVerifyAccess.state).toBe("verified");

    // 已验证账户再次申请重发应被拒绝
    await redis.del(`cooldown:auth:resend-verify:acct:${beforeVerifyAccess.auth.accountId}`);
    await expect(
      resendVerificationEmail(deps, {
        accountId: beforeVerifyAccess.auth.accountId,
        remoteIp: "10.40.0.3",
      })
    ).rejects.toMatchObject({ code: "ALREADY_VERIFIED", status: 409 });
  });
});
