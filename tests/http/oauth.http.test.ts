import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractCookiePair(setCookies: string[], name: string): string {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim() ?? "";
    if (pair.startsWith(`${name}=`)) {
      return pair;
    }
  }
  return "";
}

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

describe("T05 真实 Next.js HTTP GitHub OAuth 回调与凭据绑定解绑测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  let mockGitHubServer: http.Server;

  const tokenProfiles = new Map<
    string,
    { id: number; login: string; email: string | null; verified: boolean }
  >();

  async function cleanup() {
    await pool.query(
      "DELETE FROM accounts WHERE username_lower LIKE 't05_http_%' OR email_lower LIKE 't05_http_%'"
    );
    const keys = [
      ...(await redis.keys("*10.51.*")),
      ...(await redis.keys("*t05_http_*")),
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
          const accessToken = `tok_${parsed.code ?? ""}`;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: accessToken }));
        });
        return;
      }

      const auth = req.headers.authorization ?? "";
      const codeKey = auth.replace(/^Bearer tok_/, "");
      const profile = tokenProfiles.get(codeKey);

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
    const addr = mockGitHubServer.address() as { port: number };
    const mockGitHubBase = `http://127.0.0.1:${addr.port}`;

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        GITHUB_OAUTH_MODE: "github",
        GITHUB_CLIENT_ID: "test-client-id",
        GITHUB_CLIENT_SECRET: "test-client-secret",
        GITHUB_OAUTH_BASE_URL: mockGitHubBase,
        GITHUB_API_BASE_URL: mockGitHubBase,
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

  it("真实 HTTP OAuth 发起与回调应校验 State/Cookie 并完成 TL0 激活登录与唯一凭据保护", async () => {
    tokenProfiles.set("http_code_1", {
      id: 55001,
      login: "t05_http_gh1",
      email: "t05_http_gh1@example.com",
      verified: true,
    });

    // 1. 发起授权
    const startRes = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=login`, {
      redirect: "manual",
    });
    expect(startRes.status).toBe(302);
    const location = new URL(startRes.headers.get("location")!);
    const state = location.searchParams.get("state")!;
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    const flowCookie = extractCookiePair(getSetCookies(startRes), "hellopit_oauth_flow");
    expect(flowCookie).toContain("hellopit_oauth_flow=");

    // 2. 缺失 Cookie 时回调必须拒绝（400）
    const badCallback = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=http_code_1&state=${encodeURIComponent(state)}`,
      { redirect: "manual" }
    );
    expect(badCallback.status).toBe(400);

    // 3. 首次 GitHub OAuth 回调：未确认协议前严禁建号与发 Session，302 至 /oauth/consent 并写入 pending cookie
    const startRes2 = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=login`, {
      redirect: "manual",
    });
    const loc2 = new URL(startRes2.headers.get("location")!);
    const state2 = loc2.searchParams.get("state")!;
    const flowCookie2 = extractCookiePair(getSetCookies(startRes2), "hellopit_oauth_flow");

    const okCallback = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=http_code_1&state=${encodeURIComponent(state2)}`,
      {
        headers: { Cookie: flowCookie2, "x-real-ip": "10.51.0.1" },
        redirect: "manual",
      }
    );
    expect(okCallback.status).toBe(302);
    expect(okCallback.headers.get("location")).toBe(`${server.baseUrl}/oauth/consent`);
    const pendingCookie = extractCookiePair(getSetCookies(okCallback), "hellopit_oauth_pending");
    expect(pendingCookie).toContain("hellopit_oauth_pending=");
    expect(extractCookiePair(getSetCookies(okCallback), "hellopit_session")).toBe("");

    // 确认页展示 GitHub 账号与 4 份注册协议链接，且数据库尚未建号
    const preAccountRows = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE email_lower = 't05_http_gh1@example.com'"
    );
    expect(preAccountRows.rows).toHaveLength(0);

    const consentPageRes = await fetch(`${server.baseUrl}/oauth/consent`, {
      headers: { Cookie: pendingCookie },
    });
    expect(consentPageRes.status).toBe(200);
    const consentHtml = await consentPageRes.text();
    expect(consentHtml).toContain("@t05_http_gh1");
    expect(consentHtml).toContain("《服务条款》");
    expect(consentHtml).toContain("《Cookie 政策》");

    // 省略同意或未勾选提交 complete-signup -> 400 LEGAL_CONSENT_REQUIRED（且保留 pendingCookie 可重试）
    const deniedComplete = await fetch(`${server.baseUrl}/api/v1/auth/github/complete-signup`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: pendingCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(deniedComplete.status).toBe(400);
    expect(((await deniedComplete.json()) as { error: { code: string } }).error.code).toBe(
      "LEGAL_CONSENT_REQUIRED"
    );

    // 明确勾选同意后完成注册 -> 201 颁发 Session 并落库 4 份 registration 同意记录
    const okComplete = await fetch(`${server.baseUrl}/api/v1/auth/github/complete-signup`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: pendingCookie,
        "Content-Type": "application/json",
        "x-real-ip": "10.51.0.1",
      },
      body: JSON.stringify({ acceptLegalConsent: true }),
    });
    expect(okComplete.status).toBe(201);
    const sessionCookie = extractCookiePair(getSetCookies(okComplete), "hellopit_session");
    expect(sessionCookie).toContain("hellopit_session=");

    const meRes = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as {
      user: { publicId: string; username: string; trustLevel: number; emailVerified: boolean };
    };
    expect(meJson.user.username).toBe("t05_http_gh1");
    expect(meJson.user.trustLevel).toBe(0);
    expect(meJson.user.emailVerified).toBe(true);

    const legalAccRows = await pool.query<{ slug: string }>(
      `SELECT ld.slug
       FROM legal_acceptances la
       JOIN legal_documents ld ON ld.id = la.document_id
       JOIN accounts a ON a.id = la.account_id
       WHERE a.public_id = $1
       ORDER BY ld.slug ASC`,
      [meJson.user.publicId]
    );
    expect(legalAccRows.rows.map((r) => r.slug)).toEqual([
      "acceptable-use-policy",
      "cookie-policy",
      "privacy-policy",
      "terms-of-service",
    ]);

    // 3.5 已注册老用户再次通过 GitHub OAuth 登录 -> 直接 302 至 /，不经过 /oauth/consent
    const startRepeat = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=login`, {
      redirect: "manual",
    });
    const repeatState = new URL(startRepeat.headers.get("location")!).searchParams.get("state")!;
    const repeatFlow = extractCookiePair(getSetCookies(startRepeat), "hellopit_oauth_flow");
    const repeatCb = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=http_code_1&state=${encodeURIComponent(repeatState)}`,
      {
        headers: { Cookie: repeatFlow, "x-real-ip": "10.51.0.3" },
        redirect: "manual",
      }
    );
    expect(repeatCb.status).toBe(302);
    expect(repeatCb.headers.get("location")).toBe(`${server.baseUrl}/`);

    // 4. 通过 GitHub intent=reauth 完成重验证后，尝试解绑唯一凭据 GitHub 被拒，设置密码后即可解绑
    const reauthStart = await fetch(`${server.baseUrl}/api/v1/auth/github/start?intent=reauth`, {
      headers: { Cookie: sessionCookie },
      redirect: "manual",
    });
    expect(reauthStart.status).toBe(302);
    const reauthLoc = new URL(reauthStart.headers.get("location")!);
    const reauthFlow = extractCookiePair(getSetCookies(reauthStart), "hellopit_oauth_flow");

    const reauthCb = await fetch(
      `${server.baseUrl}/api/v1/auth/github/callback?code=http_code_1&state=${encodeURIComponent(reauthLoc.searchParams.get("state")!)}`,
      {
        headers: { Cookie: `${sessionCookie}; ${reauthFlow}`, "x-real-ip": "10.51.0.2" },
        redirect: "manual",
      }
    );
    expect(reauthCb.status).toBe(302);

    const denyUnbind = await fetch(`${server.baseUrl}/api/v1/auth/credentials/github`, {
      method: "DELETE",
      headers: { Origin: server.baseUrl, Cookie: sessionCookie },
    });
    expect(denyUnbind.status).toBe(409);

    const setPwd = await fetch(`${server.baseUrl}/api/v1/auth/credentials/password`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ newPassword: "HttpDualPassword!2026" }),
    });
    expect(setPwd.status).toBe(200);

    const okUnbind = await fetch(`${server.baseUrl}/api/v1/auth/credentials/github`, {
      method: "DELETE",
      headers: { Origin: server.baseUrl, Cookie: sessionCookie },
    });
    expect(okUnbind.status).toBe(200);
  });
});
