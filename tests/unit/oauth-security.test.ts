import crypto from "node:crypto";
import http from "node:http";
import { describe, expect, it } from "vitest";
import { GitHubOAuthHttpAdapter } from "@/shared/adapters";
import { generatePkcePair } from "@/shared/security";

describe("T05 GitHub OAuth PKCE 与适配器单元测试", () => {
  it("PKCE 生成器应输出合法 RFC 7636 S256 code_challenge", () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();
    expect(codeVerifier.length).toBeGreaterThanOrEqual(40);
    const expected = crypto
      .createHash("sha256")
      .update(codeVerifier, "ascii")
      .digest("base64url");
    expect(codeChallenge).toBe(expected);
  });

  it("GitHubOAuthHttpAdapter 应构造 PKCE 授权链接并正确换取用户信息与已验证主邮箱", async () => {
    let capturedVerifier = "";

    const mockGitHub = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
        let body = "";
        req.on("data", (c) => {
          body += c.toString();
        });
        req.on("end", () => {
          const parsed = JSON.parse(body) as { code_verifier?: string };
          capturedVerifier = parsed.code_verifier ?? "";
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: "gho_test_token_123" }));
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/user") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: 9001, login: "octo-dev", email: null }));
        return;
      }

      if (req.method === "GET" && url.pathname === "/user/emails") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify([
            { email: "unverified@example.com", primary: false, verified: false },
            { email: "octo@example.com", primary: true, verified: true },
          ])
        );
        return;
      }

      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => mockGitHub.listen(0, "127.0.0.1", resolve));
    const addr = mockGitHub.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const adapter = new GitHubOAuthHttpAdapter("cid", "csec", {
        oauthBaseUrl: base,
        apiBaseUrl: base,
      });

      const authUrl = new URL(
        adapter.buildAuthorizationUrl({
          state: "state123",
          codeChallenge: "challenge123",
          redirectUri: "http://127.0.0.1:3000/api/v1/auth/github/callback",
        })
      );
      expect(authUrl.searchParams.get("code_challenge")).toBe("challenge123");
      expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
      expect(authUrl.searchParams.get("state")).toBe("state123");

      const profile = await adapter.exchangeCodeForProfile({
        code: "code_abc",
        codeVerifier: "verifier_xyz",
        redirectUri: "http://127.0.0.1:3000/api/v1/auth/github/callback",
      });

      expect(capturedVerifier).toBe("verifier_xyz");
      expect(profile.githubUserId).toBe("9001");
      expect(profile.login).toBe("octo-dev");
      expect(profile.email).toBe("octo@example.com");
      expect(profile.emailVerified).toBe(true);
    } finally {
      await new Promise<void>((resolve) => mockGitHub.close(() => resolve()));
    }
  });
});
