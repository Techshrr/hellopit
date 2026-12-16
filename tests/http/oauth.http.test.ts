import crypto from "node:crypto";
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
  let mockGoogleServer: http.Server;

  const googleRsaKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const googlePublicJwk = {
    ...(googleRsaKeys.publicKey.export({ format: "jwk" }) as Record<string, unknown>),
    kid: "t05-gg-kid",
    alg: "RS256",
    use: "sig",
  };
  const googleCodeProfiles = new Map<
    string,
    { sub: string; email: string; verified: boolean; name: string }
  >();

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

    const ggNonceByState = new Map<string, string>();
    const ggCodeToNonce = new Map<string, string>();

    mockGoogleServer = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/token") {
        let body = "";
        req.on("data", (c) => {
          body += c.toString();
        });
        req.on("end", () => {
          const params = new URLSearchParams(body);
          const code = params.get("code") ?? "";
          const profile = googleCodeProfiles.get(code);
          if (!profile) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "invalid_grant" }));
            return;
          }
          const b64u = (v: Buffer | string) =>
            Buffer.from(v).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
          const h = b64u(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "t05-gg-kid" }));
          const p = b64u(
            JSON.stringify({
              iss: "https://accounts.google.com",
              aud: "test-google-client-id",
              sub: profile.sub,
              email: profile.email,
              email_verified: profile.verified,
              name: profile.name,
              nonce: ggCodeToNonce.get(code) ?? ggNonceByState.get("last") ?? "",
              exp: Math.floor(Date.now() / 1000) + 600,
            })
          );
          const sig = crypto.sign("sha256", Buffer.from(`${h}.${p}`, "utf8"), googleRsaKeys.privateKey);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              access_token: `gg_tok_${code}`,
              id_token: `${h}.${p}.${b64u(sig)}`,
            })
          );
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/certs") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ keys: [googlePublicJwk] }));
        return;
      }
      res.writeHead(404).end();
    });
    (mockGoogleServer as http.Server & { ggCodeToNonce?: Map<string, string> }).ggCodeToNonce =
      ggCodeToNonce;

    await new Promise<void>((resolve) => mockGoogleServer.listen(0, "127.0.0.1", resolve));
    const ggAddr = mockGoogleServer.address() as { port: number };
    const mockGoogleBase = `http://127.0.0.1:${ggAddr.port}`;

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        GITHUB_OAUTH_MODE: "github",
        GITHUB_CLIENT_ID: "test-client-id",
        GITHUB_CLIENT_SECRET: "test-client-secret",
        GITHUB_OAUTH_BASE_URL: mockGitHubBase,
        GITHUB_API_BASE_URL: mockGitHubBase,
        GOOGLE_OAUTH_MODE: "google",
        GOOGLE_CLIENT_ID: "test-google-client-id",
        GOOGLE_CLIENT_SECRET: "test-google-client-secret",
        GOOGLE_OAUTH_AUTH_URL: `${mockGoogleBase}/auth`,
        GOOGLE_OAUTH_TOKEN_URL: `${mockGoogleBase}/token`,
        GOOGLE_OAUTH_USERINFO_URL: `${mockGoogleBase}/userinfo`,
        GOOGLE_OAUTH_JWKS_URL: `${mockGoogleBase}/certs`,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await new Promise<void>((resolve) => mockGitHubServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockGoogleServer.close(() => resolve()));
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

  it("真实 HTTP Google OAuth / OIDC 回调应校验 JWKS+nonce 并完成协议确认、二次直登、解绑及安全响应头核验", async () => {
    // 1. 核验应用层全局安全响应头（HTML 页面与 JSON API）
    const [homeRes, healthRes] = await Promise.all([
      fetch(`${server.baseUrl}/`),
      fetch(`${server.baseUrl}/api/health`),
    ]);
    for (const res of [homeRes, healthRes]) {
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(res.headers.get("permissions-policy")).toBe("camera=(), microphone=(), geolocation=()");
    }

    // 2. 发起 Google OAuth 登录 -> 302 含 PKCE 与 nonce
    googleCodeProfiles.set("gg_http_code_1", {
      sub: "gg_sub_http_1",
      email: "t05_http_gg1@example.com",
      verified: true,
      name: "Http Google One",
    });

    const startRes = await fetch(`${server.baseUrl}/api/v1/auth/google/start?intent=login`, {
      redirect: "manual",
    });
    expect(startRes.status).toBe(302);
    const loc = new URL(startRes.headers.get("location")!);
    const state = loc.searchParams.get("state")!;
    const nonce = loc.searchParams.get("nonce")!;
    expect(loc.searchParams.get("response_type")).toBe("code");
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
    expect(nonce.length).toBeGreaterThan(10);

    const ggCodeMap = (mockGoogleServer as http.Server & { ggCodeToNonce?: Map<string, string> })
      .ggCodeToNonce!;
    ggCodeMap.set("gg_http_code_1", nonce);

    const flowCookie = extractCookiePair(getSetCookies(startRes), "hellopit_oauth_flow");
    expect(flowCookie).toContain("hellopit_oauth_flow=");

    // 3. 首次回调 -> 跳转 /oauth/consent 并展示 Google 预览
    const cbRes = await fetch(
      `${server.baseUrl}/api/v1/auth/google/callback?code=gg_http_code_1&state=${encodeURIComponent(state)}`,
      {
        headers: { Cookie: flowCookie, "x-real-ip": "10.51.1.1" },
        redirect: "manual",
      }
    );
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get("location")).toBe(`${server.baseUrl}/oauth/consent`);
    const pendingCookie = extractCookiePair(getSetCookies(cbRes), "hellopit_oauth_pending");

    const consentHtml = await (
      await fetch(`${server.baseUrl}/oauth/consent`, { headers: { Cookie: pendingCookie } })
    ).text();
    expect(consentHtml).toContain("t05_http_gg1");
    expect(consentHtml).toContain("Google 邮箱已验证");

    // 4. 提交通用 /api/v1/auth/oauth/complete-signup 完成建号
    const completeRes = await fetch(`${server.baseUrl}/api/v1/auth/oauth/complete-signup`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: pendingCookie,
        "Content-Type": "application/json",
        "x-real-ip": "10.51.1.1",
      },
      body: JSON.stringify({ acceptLegalConsent: true }),
    });
    expect(completeRes.status).toBe(201);
    const sessionCookie = extractCookiePair(getSetCookies(completeRes), "hellopit_session");

    // 5. 再次登录直接 302 至 /
    const startRepeat = await fetch(`${server.baseUrl}/api/v1/auth/google/start?intent=login`, {
      redirect: "manual",
    });
    const rLoc = new URL(startRepeat.headers.get("location")!);
    const rFlow = extractCookiePair(getSetCookies(startRepeat), "hellopit_oauth_flow");
    ggCodeMap.set("gg_http_code_1", rLoc.searchParams.get("nonce")!);

    const rCb = await fetch(
      `${server.baseUrl}/api/v1/auth/google/callback?code=gg_http_code_1&state=${encodeURIComponent(rLoc.searchParams.get("state")!)}`,
      {
        headers: { Cookie: rFlow, "x-real-ip": "10.51.1.2" },
        redirect: "manual",
      }
    );
    expect(rCb.status).toBe(302);
    expect(rCb.headers.get("location")).toBe(`${server.baseUrl}/`);

    // 6. 设置密码并 Google 重验证后，通过 DELETE /api/v1/auth/credentials/google 解绑
    const reStart = await fetch(`${server.baseUrl}/api/v1/auth/google/start?intent=reauth`, {
      headers: { Cookie: sessionCookie },
      redirect: "manual",
    });
    const reLoc = new URL(reStart.headers.get("location")!);
    const reFlow = extractCookiePair(getSetCookies(reStart), "hellopit_oauth_flow");
    ggCodeMap.set("gg_http_code_1", reLoc.searchParams.get("nonce")!);
    const reCb = await fetch(
      `${server.baseUrl}/api/v1/auth/google/callback?code=gg_http_code_1&state=${encodeURIComponent(reLoc.searchParams.get("state")!)}`,
      {
        headers: { Cookie: `${sessionCookie}; ${reFlow}`, "x-real-ip": "10.51.1.3" },
        redirect: "manual",
      }
    );
    expect(reCb.status).toBe(302);

    const setPwdRes = await fetch(`${server.baseUrl}/api/v1/auth/credentials/password`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ newPassword: "HttpGooglePassword!2026" }),
    });
    expect(setPwdRes.status).toBe(200);

    const unbindRes = await fetch(`${server.baseUrl}/api/v1/auth/credentials/google`, {
      method: "DELETE",
      headers: { Origin: server.baseUrl, Cookie: sessionCookie },
    });
    expect(unbindRes.status).toBe(200);
  });
});
