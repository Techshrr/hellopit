import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { generateOpaqueToken, hashSecretToken } from "@/shared/security";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function getSetCookies(res: Response): string[] {
  const headersWithGetSetCookie = res.headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof headersWithGetSetCookie.getSetCookie === "function") {
    return headersWithGetSetCookie.getSetCookie();
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

function extractCookiePair(setCookies: string[], name: string): string {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim() ?? "";
    if (pair.startsWith(`${name}=`)) {
      return pair;
    }
  }
  return "";
}

describe("V2-T03 真实 Next.js HTTP 全站中央邮箱白名单、OAuth 与存量恢复测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  let mockGitHubServer: http.Server;

  const oauthProfiles = new Map<
    string,
    { id: number; login: string; email: string | null; verified: boolean }
  >();

  async function cleanup() {
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 'http_t03_%' OR email_lower LIKE '%@t03temp.example' OR email_lower LIKE 'rescued_t03%'"
    );
    await pool.query(
      "DELETE FROM email_domain_allowlist WHERE normalized_domain = 't03temp.example'"
    );
    const keys = [
      ...(await redis.keys("*10.63.*")),
      ...(await redis.keys("*http_t03_*")),
      ...(await redis.keys("cooldown:auth:*")),
      ...(await redis.keys("rl:auth:*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    mockGitHubServer = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
        let body = "";
        req.on("data", (c) => {
          body += c.toString();
        });
        req.on("end", () => {
          const parsed = JSON.parse(body) as { code?: string };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: `tok_${parsed.code ?? ""}` }));
        });
        return;
      }

      const codeKey = (req.headers.authorization ?? "").replace(/^Bearer tok_/, "");
      const profile = oauthProfiles.get(codeKey);
      if (req.method === "GET" && url.pathname === "/user") {
        if (!profile) {
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: profile.id, login: profile.login, email: profile.email }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/user/emails") {
        if (!profile) {
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify(
            profile.email
              ? [{ email: profile.email, primary: true, verified: profile.verified }]
              : []
          )
        );
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => mockGitHubServer.listen(0, "127.0.0.1", resolve));
    const port = (mockGitHubServer.address() as { port: number }).port;
    const mockBase = `http://127.0.0.1:${port}`;

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        GITHUB_OAUTH_MODE: "github",
        GITHUB_CLIENT_ID: "t03-client-id",
        GITHUB_CLIENT_SECRET: "t03-client-secret",
        GITHUB_OAUTH_BASE_URL: mockBase,
        GITHUB_API_BASE_URL: mockBase,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await new Promise<void>((resolve) => mockGitHubServer.close(() => resolve()));
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  async function registerAndVerifyUser(email: string, username: string, ip: string) {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": ip,
      },
      body: JSON.stringify({
        email,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractCookiePair(getSetCookies(regRes), "hellopit_session");
    await pool.query(
      `UPDATE accounts SET email_verified_at = now() WHERE username_lower = $1`,
      [username.toLowerCase()]
    );
    return cookie;
  }

  it("非白名单邮箱注册、登录、密码重置与 GitHub OAuth 建号均返回 403 EMAIL_DOMAIN_NOT_ALLOWED 且防枚举", async () => {
    // 1. 注册非白名单域名（含反子串域 notexample.com）
    for (const badEmail of ["evil@forbidden.invalid", "sub@notexample.com", "sub@example.com.evil.invalid"]) {
      const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          "Content-Type": "application/json",
          "x-real-ip": "10.63.0.1",
        },
        body: JSON.stringify({
          email: badEmail,
          username: "http_t03_bad1",
          password: "Password123!",
          turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
        }),
      });
      expect(regRes.status).toBe(403);
      const body = (await regRes.json()) as { error: { code: string } };
      expect(body.error.code).toBe("EMAIL_DOMAIN_NOT_ALLOWED");
    }

    // 2. 登录与密码重置（前置防枚举：未查库即返回 403 EMAIL_DOMAIN_NOT_ALLOWED）
    const loginRes = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.63.0.2",
      },
      body: JSON.stringify({
        email: "nobody@forbidden.invalid",
        password: "Password123!",
      }),
    });
    expect(loginRes.status).toBe(403);
    expect(((await loginRes.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );

    const resetRes = await fetch(`${server.baseUrl}/api/v1/auth/password-reset/request`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.63.0.3",
      },
      body: JSON.stringify({
        email: "nobody@forbidden.invalid",
        turnstileToken: "ok",
      }),
    });
    expect(resetRes.status).toBe(403);
    expect(((await resetRes.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );

    // 3. GitHub OAuth 新用户（主邮箱不在白名单）回调被拒
    oauthProfiles.set("gh_bad_domain", {
      id: 963001,
      login: "http_t03_gh_bad",
      email: "http_t03_gh_bad@forbidden.invalid",
      verified: true,
    });
    const startRes = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=login`, {
      redirect: "manual",
    });
    const state = new URL(startRes.headers.get("location")!).searchParams.get("state")!;
    const flowCookie = extractCookiePair(getSetCookies(startRes), "hellopit_oauth_flow");
    const cbRes = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=gh_bad_domain&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: flowCookie, "x-real-ip": "10.63.0.4" }, redirect: "manual" }
    );
    expect(cbRes.status).toBe(403);
    expect(((await cbRes.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );
  });

  it("Admin API 管理白名单写 moderation_logs、/api/health 报配置态，域移出后存量用户支持温和锁定与换绑自救", async () => {
    // 1. 检查 /api/health
    const healthRes = await fetch(`${server.baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as {
      allowlistConfigured: boolean;
      checks: { emailAllowlist: string };
    };
    expect(healthBody.allowlistConfigured).toBe(true);
    expect(healthBody.checks.emailAllowlist).toBe("configured");

    // 2. 创建 Admin 和普通 Member
    const adminCookie = await registerAndVerifyUser(
      "http_t03_admin@example.com",
      "http_t03_admin",
      "10.63.1.1"
    );
    await pool.query(`UPDATE accounts SET role = 'admin' WHERE username_lower = 'http_t03_admin'`);

    const normalCookie = await registerAndVerifyUser(
      "http_t03_member@example.com",
      "http_t03_member",
      "10.63.1.2"
    );

    // 非 Admin 访问白名单接口返回 403
    const nonAdminRes = await fetch(`${server.baseUrl}/api/v1/admin/email-allowlist`, {
      headers: { Cookie: normalCookie },
    });
    expect(nonAdminRes.status).toBe(403);

    // 3. Admin 未重验证前 POST 白名单同样被拒 403 REAUTH_REQUIRED，完成密码重验证后才允许新增域名
    const addBlockedRes = await fetch(`${server.baseUrl}/api/v1/admin/email-allowlist`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        domain: "t03temp.example",
        allowSubdomains: false,
        note: "临时测试合作域",
        reason: "V2-T03 HTTP integration test",
      }),
    });
    expect(addBlockedRes.status).toBe(403);
    expect(((await addBlockedRes.json()) as { error: { code: string } }).error.code).toBe(
      "REAUTH_REQUIRED"
    );

    const preAddReauth = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(preAddReauth.status).toBe(200);

    const addRes = await fetch(`${server.baseUrl}/api/v1/admin/email-allowlist`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        domain: "t03temp.example",
        allowSubdomains: false,
        note: "临时测试合作域",
        reason: "V2-T03 HTTP integration test",
      }),
    });
    expect(addRes.status).toBe(201);

    // 验证写入 moderation_logs
    const modLogs = await pool.query<{ action: string }>(
      `SELECT action FROM moderation_logs WHERE target_type = 'email_allowlist' AND target_public_id = 't03temp.example'`
    );
    expect(modLogs.rows.map((r) => r.action)).toContain("email_allowlist_add");

    // 4. 通过 GitHub OAuth 注册并激活一个位于 t03temp.example 的用户
    oauthProfiles.set("gh_temp_ok", {
      id: 963002,
      login: "http_t03_gh_temp",
      email: "tempgh@t03temp.example",
      verified: true,
    });
    const ghStart1 = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=login`, {
      redirect: "manual",
    });
    const ghState1 = new URL(ghStart1.headers.get("location")!).searchParams.get("state")!;
    const ghFlow1 = extractCookiePair(getSetCookies(ghStart1), "hellopit_oauth_flow");
    const ghCb1 = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=gh_temp_ok&state=${encodeURIComponent(ghState1)}`,
      { headers: { Cookie: ghFlow1, "x-real-ip": "10.63.1.5" }, redirect: "manual" }
    );
    expect(ghCb1.status).toBe(302);
    expect(ghCb1.headers.get("location")).toBe(`${server.baseUrl}/oauth/consent`);
    const ghPending1 = extractCookiePair(getSetCookies(ghCb1), "hellopit_oauth_pending");
    const ghComplete1 = await fetch(`${server.baseUrl}/api/v1/auth/github/complete-signup`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: ghPending1,
        "Content-Type": "application/json",
        "x-real-ip": "10.63.1.5",
      },
      body: JSON.stringify({ acceptLegalConsent: true }),
    });
    expect(ghComplete1.status).toBe(201);

    // 4b. 同时注册普通密码账号 tempuser@t03temp.example
    const tempSessionCookie = await registerAndVerifyUser(
      "tempuser@t03temp.example",
      "http_t03_tempuser",
      "10.63.1.3"
    );

    // 5. 清除刚才的 reauth 状态后，验证移出白名单域名同样先返回 403 REAUTH_REQUIRED，完成重验证后才允许执行 DELETE
    const reauthKeys = await redis.keys("*reauth*");
    if (reauthKeys.length > 0) await redis.del(...reauthKeys);
    const delBlockedRes = await fetch(`${server.baseUrl}/api/v1/admin/email-allowlist/t03temp.example`, {
      method: "DELETE",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "下线合作域触发存量自救" }),
    });
    expect(delBlockedRes.status).toBe(403);
    expect(((await delBlockedRes.json()) as { error: { code: string } }).error.code).toBe(
      "REAUTH_REQUIRED"
    );

    const reauthAdminRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(reauthAdminRes.status).toBe(200);

    const delRes = await fetch(`${server.baseUrl}/api/v1/admin/email-allowlist/t03temp.example`, {
      method: "DELETE",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "下线合作域触发存量自救" }),
    });
    expect(delRes.status).toBe(200);

    // 5b. 原已存在 OAuth 用户（域名刚被移出）仍可通过 GitHub 重新登录进入自救态（不挡已有 OAuth 重登，但标 emailDomainAllowed=false）
    const ghStart2 = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=login`, {
      redirect: "manual",
    });
    const ghState2 = new URL(ghStart2.headers.get("location")!).searchParams.get("state")!;
    const ghFlow2 = extractCookiePair(getSetCookies(ghStart2), "hellopit_oauth_flow");
    const ghCb2 = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=gh_temp_ok&state=${encodeURIComponent(ghState2)}`,
      { headers: { Cookie: ghFlow2, "x-real-ip": "10.63.1.6" }, redirect: "manual" }
    );
    expect(ghCb2.status).toBe(302);
    const ghRescuedSession = extractCookiePair(getSetCookies(ghCb2), "hellopit_session");
    expect(ghRescuedSession).toContain("hellopit_session=");
    const ghMeRes = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: ghRescuedSession },
    });
    expect(ghMeRes.status).toBe(200);
    expect(((await ghMeRes.json()) as { user: { emailDomainAllowed: boolean } }).user.emailDomainAllowed).toBe(
      false
    );

    // 6. 此时 tempuser 携带现有会话：
    // 6a. GET /api/v1/auth/me 放行并标记 emailDomainAllowed=false
    const meRes = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: tempSessionCookie },
    });
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as {
      user: { publicId: string; emailDomainAllowed: boolean };
    };
    expect(meJson.user.emailDomainAllowed).toBe(false);

    // 6b. 业务写接口（发帖、解绑 GitHub 等）被拦截返回 403 EMAIL_DOMAIN_NOT_ALLOWED
    const postTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: tempSessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug: "tech",
        title: "Should be blocked due to removed email domain",
        bodyMarkdown: "blocked body",
      }),
    });
    expect(postTopicRes.status).toBe(403);
    expect(((await postTopicRes.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );

    const delGhRes = await fetch(`${server.baseUrl}/api/v1/auth/credentials/github`, {
      method: "DELETE",
      headers: {
        Origin: server.baseUrl,
        Cookie: tempSessionCookie,
      },
    });
    expect(delGhRes.status).toBe(403);

    // 6c. 密码登录被拦截（普通入口拒收已移出域）
    const blockedLogin = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.63.1.7",
      },
      body: JSON.stringify({
        email: "tempuser@t03temp.example",
        password: "Password123!",
      }),
    });
    expect(blockedLogin.status).toBe(403);
    expect(((await blockedLogin.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );

    // 6d. 自救流程：reauthenticate -> email-change/request（禁止换绑非白名单域名，仅允许换绑到白名单域）
    const reauthRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: tempSessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(reauthRes.status).toBe(200);

    const badChangeReq = await fetch(`${server.baseUrl}/api/v1/auth/email-change/request`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: tempSessionCookie,
        "Content-Type": "application/json",
        "x-real-ip": "10.63.1.8",
      },
      body: JSON.stringify({ newEmail: "stillbad@forbidden.invalid" }),
    });
    expect(badChangeReq.status).toBe(403);
    expect(((await badChangeReq.json()) as { error: { code: string } }).error.code).toBe(
      "EMAIL_DOMAIN_NOT_ALLOWED"
    );

    const changeReqRes = await fetch(`${server.baseUrl}/api/v1/auth/email-change/request`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: tempSessionCookie,
        "Content-Type": "application/json",
        "x-real-ip": "10.63.1.4",
      },
      body: JSON.stringify({ newEmail: "rescued_t03@example.com" }),
    });
    expect(changeReqRes.status).toBe(200);

    // 写入可观测 Token Hash 并调用 POST /api/v1/auth/email-change/confirm 完成换绑恢复
    const confirmToken = generateOpaqueToken();
    const tokenHash = hashSecretToken(confirmToken);
    const acctRes = await pool.query<{ id: number }>(
      `SELECT id FROM accounts WHERE username_lower = 'http_t03_tempuser'`
    );
    await pool.query(
      `INSERT INTO auth_tokens (account_id, purpose, token_hash, target_email, expires_at)
       VALUES ($1, 'email_change', $2, 'rescued_t03@example.com', NOW() + interval '15 minutes')`,
      [acctRes.rows[0]!.id, tokenHash]
    );
    const confirmRes = await fetch(`${server.baseUrl}/api/v1/auth/email-change/confirm`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: confirmToken }),
    });
    expect(confirmRes.status).toBe(200);

    const meAfterConfirm = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: tempSessionCookie },
    });
    expect(meAfterConfirm.status).toBe(200);
    expect(
      ((await meAfterConfirm.json()) as { user: { emailDomainAllowed: boolean } }).user
        .emailDomainAllowed
    ).toBe(true);
    // 消除 TS 未使用 db 告警
    expect(db).toBeDefined();
  });
});
