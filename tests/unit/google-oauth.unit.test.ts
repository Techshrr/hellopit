import crypto from "node:crypto";
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GoogleOAuthHttpAdapter } from "@/shared/adapters/google-oauth";

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function signRs256Jwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid = "test-kid-1"
): string {
  const headerSegment = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
  const payloadSegment = b64url(JSON.stringify(payload));
  const signingInput = Buffer.from(`${headerSegment}.${payloadSegment}`, "utf8");
  const sig = crypto.sign("sha256", signingInput, privateKey);
  return `${headerSegment}.${payloadSegment}.${b64url(sig)}`;
}

describe("Google OAuth 2.0 / OIDC Adapter 加密验签与安全声明校验单元测试", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicJwk = {
    ...(publicKey.export({ format: "jwk" }) as Record<string, unknown>),
    kid: "test-kid-1",
    alg: "RS256",
    use: "sig",
  };

  let mockServer: http.Server;
  let baseUrl = "";
  let nextIdToken = "";

  beforeAll(async () => {
    mockServer = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/token") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            access_token: "google_access_tok",
            id_token: nextIdToken,
            token_type: "Bearer",
          })
        );
        return;
      }
      if (req.method === "GET" && url.pathname === "/certs") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ keys: [publicJwk] }));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
    const addr = mockServer.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  });

  it("buildAuthorizationUrl 应携带 PKCE S256、nonce 与标准 OIDC scope", () => {
    const adapter = new GoogleOAuthHttpAdapter("gg-cid", "gg-csec");
    const url = new URL(
      adapter.buildAuthorizationUrl({
        state: "st-123",
        nonce: "nc-456",
        codeChallenge: "cc-789",
        redirectUri: "https://staging.hellopit.com/api/v1/auth/google/callback",
      })
    );
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("gg-cid");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("nonce")).toBe("nc-456");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("exchangeCodeForProfile 应严格验证 JWKS RS256 签名、iss、aud、exp 与 nonce", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const adapter = new GoogleOAuthHttpAdapter("gg-cid", "gg-csec", {
      tokenUrl: `${baseUrl}/token`,
      jwksUrl: `${baseUrl}/certs`,
      nowEpochSeconds: () => nowSec,
    });

    nextIdToken = signRs256Jwt(
      {
        iss: "https://accounts.google.com",
        aud: "gg-cid",
        sub: "109876543210",
        email: "alice.oidc@gmail.com",
        email_verified: true,
        name: "Alice OIDC",
        nonce: "expected-nonce-1",
        exp: nowSec + 300,
      },
      privateKey
    );

    const profile = await adapter.exchangeCodeForProfile({
      code: "auth-code",
      codeVerifier: "verifier",
      expectedNonce: "expected-nonce-1",
      redirectUri: "https://staging.hellopit.com/api/v1/auth/google/callback",
    });
    expect(profile).toMatchObject({
      googleUserId: "109876543210",
      login: "alice.oidc",
      email: "alice.oidc@gmail.com",
      emailVerified: true,
    });

    // 错误 nonce 必须拒绝
    await expect(
      adapter.exchangeCodeForProfile({
        code: "auth-code",
        codeVerifier: "verifier",
        expectedNonce: "wrong-nonce",
        redirectUri: "https://staging.hellopit.com/api/v1/auth/google/callback",
      })
    ).rejects.toThrow(/nonce mismatch/i);

    // 篡改签名必须拒绝
    const parts = nextIdToken.split(".");
    nextIdToken = `${parts[0]}.${parts[1]}.AAAA`;
    await expect(
      adapter.exchangeCodeForProfile({
        code: "auth-code",
        codeVerifier: "verifier",
        expectedNonce: "expected-nonce-1",
        redirectUri: "https://staging.hellopit.com/api/v1/auth/google/callback",
      })
    ).rejects.toThrow(/signature verification failed/i);

    // 错误受众 aud 必须拒绝
    nextIdToken = signRs256Jwt(
      {
        iss: "https://accounts.google.com",
        aud: "other-client",
        sub: "109876543210",
        email: "alice.oidc@gmail.com",
        email_verified: true,
        nonce: "expected-nonce-1",
        exp: nowSec + 300,
      },
      privateKey
    );
    await expect(
      adapter.exchangeCodeForProfile({
        code: "auth-code",
        codeVerifier: "verifier",
        expectedNonce: "expected-nonce-1",
        redirectUri: "https://staging.hellopit.com/api/v1/auth/google/callback",
      })
    ).rejects.toThrow(/audience mismatch/i);

    // 过期 ID Token 必须拒绝
    nextIdToken = signRs256Jwt(
      {
        iss: "https://accounts.google.com",
        aud: "gg-cid",
        sub: "109876543210",
        email: "alice.oidc@gmail.com",
        email_verified: true,
        nonce: "expected-nonce-1",
        exp: nowSec - 120,
      },
      privateKey
    );
    await expect(
      adapter.exchangeCodeForProfile({
        code: "auth-code",
        codeVerifier: "verifier",
        expectedNonce: "expected-nonce-1",
        redirectUri: "https://staging.hellopit.com/api/v1/auth/google/callback",
      })
    ).rejects.toThrow(/expired/i);
  });
});
