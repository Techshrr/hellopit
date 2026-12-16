import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedTaxonomy } from "@/modules/taxonomy";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

describe("T21 真实 Next.js HTTP Admin 权限拦截、邀请制注册流转与永久封禁即时登出测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM system_configs WHERE key = 'identity.registration_policy'"
    );
    await pool.query(
      "DELETE FROM invite_codes WHERE created_by_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t21_%')"
    );
    await pool.query(
      "DELETE FROM moderation_logs WHERE actor_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t21_%')"
    );
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t21_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t21-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t21-%'");
    const keys = [
      ...(await redis.keys("*10.210.*")),
      ...(await redis.keys("*http_t21_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t21-tab", name: "T21HTTP频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t21-tab",
          slug: "http-t21-node",
          name: "T21HTTP节点",
          isTradeEnabled: false,
          sortOrder: 1,
        },
      ],
    });

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await cleanup();
    await redis.quit();
    await pool.end();
  });

  async function registerAndVerifyHttp(
    username: string,
    ip: string,
    role: "member" | "moderator" | "admin" = "member"
  ) {
    const email = `${username}@example.com`;
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        "X-Forwarded-For": ip,
      },
      body: JSON.stringify({
        email,
        username,
        password: "Password!234",
        turnstileToken: "pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));
    const body = (await regRes.json()) as { user: { publicId: string } };

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), role = $1 WHERE public_id = $2",
      [role, body.user.publicId]
    );

    return {
      publicId: body.user.publicId,
      username,
      email,
      cookie,
    };
  }

  it("非 Admin 访问 /api/v1/admin/* 返回 403；邀请制开关在 HTTP 注册流生效；永久封禁后旧 Cookie 下一次请求立返 401", async () => {
    const admin = await registerAndVerifyHttp("http_t21_admin", "10.210.0.1", "admin");
    const mod = await registerAndVerifyHttp("http_t21_mod", "10.210.0.2", "moderator");
    const victim = await registerAndVerifyHttp("http_t21_victim", "10.210.0.3", "member");

    // 1. 非 Admin（含 Moderator）访问所有后台 API 均返回 403
    const modForbiddenGet = await fetch(`${server.baseUrl}/api/v1/admin/registration`, {
      headers: { Cookie: mod.cookie },
    });
    expect(modForbiddenGet.status).toBe(403);

    const memberForbiddenPost = await fetch(
      `${server.baseUrl}/api/v1/admin/taxonomy/tabs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: server.baseUrl,
          Cookie: victim.cookie,
        },
        body: JSON.stringify({ slug: "http-t21-fail", name: "越权创建" }),
      }
    );
    expect(memberForbiddenPost.status).toBe(403);

    // 非 Admin 访问 /admin 页面展示无权提示而非后台控制台
    const memberAdminPage = await fetch(`${server.baseUrl}/admin`, {
      headers: { Cookie: victim.cookie },
    });
    expect(memberAdminPage.status).toBe(200);
    const memberPageHtml = await memberAdminPage.text();
    expect(memberPageHtml).toContain("403 无权访问超级管理员后台");

    // 2. Admin 通过 HTTP 开启邀请制注册 & 生成一次性邀请码
    const switchRes = await fetch(`${server.baseUrl}/api/v1/admin/registration`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: admin.cookie,
      },
      body: JSON.stringify({ mode: "invite_only", reason: "HTTP测试关闭公开注册" }),
    });
    expect(switchRes.status).toBe(200);

    // /register SSR 页面渲染邀请码输入框
    const registerPageHtml = await (await fetch(`${server.baseUrl}/register`)).text();
    expect(registerPageHtml).toContain("注册邀请码");

    // 无码注册被拒 403
    const uninvitedReg = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        "X-Forwarded-For": "10.210.0.4",
      },
      body: JSON.stringify({
        email: "http_t21_noinv@example.com",
        username: "http_t21_noinv",
        password: "Password!234",
        turnstileToken: "pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(uninvitedReg.status).toBe(403);

    // Admin 生成 1 个邀请码
    const createInvRes = await fetch(
      `${server.baseUrl}/api/v1/admin/registration/invites`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: server.baseUrl,
          Cookie: admin.cookie,
        },
        body: JSON.stringify({ note: "HTTP E2E 邀请" }),
      }
    );
    expect(createInvRes.status).toBe(201);
    const { invite } = (await createInvRes.json()) as { invite: { code: string } };

    // 凭邀请码注册成功 201，复用同邀请码立即 403
    const invitedReg = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        "X-Forwarded-For": "10.210.0.5",
      },
      body: JSON.stringify({
        email: "http_t21_invok@example.com",
        username: "http_t21_invok",
        password: "Password!234",
        turnstileToken: "pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
        inviteCode: invite.code,
      }),
    });
    expect(invitedReg.status).toBe(201);

    const replayInvReg = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        "X-Forwarded-For": "10.210.0.6",
      },
      body: JSON.stringify({
        email: "http_t21_invdup@example.com",
        username: "http_t21_invdup",
        password: "Password!234",
        turnstileToken: "pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
        inviteCode: invite.code,
      }),
    });
    expect(replayInvReg.status).toBe(403);

    // 3. 永久封禁即时吊销旧 Cookie：先确认 victim 的 Cookie 当前可用 (200)
    const beforeBanMe = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: victim.cookie },
    });
    expect(beforeBanMe.status).toBe(200);

    const banRes = await fetch(
      `${server.baseUrl}/api/v1/admin/accounts/${victim.publicId}/ban`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: server.baseUrl,
          Cookie: admin.cookie,
        },
        body: JSON.stringify({ reason: "HTTP测试验证永久封禁即时下线" }),
      }
    );
    expect(banRes.status).toBe(200);

    // 下一次请求携带同一 Session Cookie 立即返回 401
    const afterBanMe = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: victim.cookie },
    });
    expect(afterBanMe.status).toBe(401);

    // 个人主页展示永久封禁标识
    const profileHtml = await (
      await fetch(`${server.baseUrl}/u/${encodeURIComponent(victim.username)}`)
    ).text();
    expect(profileHtml).toContain("已永久封禁");
  });
});
