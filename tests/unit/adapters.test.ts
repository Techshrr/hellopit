import { describe, expect, it } from "vitest";
import {
  FakeGitHubOAuthAdapter,
  FakeMailAdapter,
  FakeObjectStorageAdapter,
  FakeTurnstileAdapter,
} from "@/shared/adapters";

describe("T02 四大独立外部 Adapter 与 Fake 单元测试", () => {
  it("FakeMailAdapter 应捕获邮件内容并支持失败模拟", async () => {
    const mail = new FakeMailAdapter();
    mail.failNext(new Error("SMTP timeout"));
    await expect(
      mail.send({ to: "a@example.com", subject: "验证", text: "code" })
    ).rejects.toThrow("SMTP timeout");

    const res = await mail.send({
      to: "a@example.com",
      subject: "验证邮箱",
      text: "请点击验证链接",
    });
    expect(res.accepted).toBe(true);
    expect(mail.sentMessages).toHaveLength(1);
    expect(mail.sentMessages[0]?.to).toBe("a@example.com");
  });

  it("FakeObjectStorageAdapter 应返回隔离 Origin URL 并支持完整读写删", async () => {
    const storage = new FakeObjectStorageAdapter("https://media.hellopit.test");
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const meta = await storage.putObject({
      key: "images/sample.webp",
      body: bytes,
      contentType: "image/webp",
    });

    expect(meta.url).toBe("https://media.hellopit.test/images/sample.webp");
    expect(meta.sizeBytes).toBe(4);
    expect(await storage.exists("images/sample.webp")).toBe(true);
    expect(await storage.getObject("images/sample.webp")).toEqual(bytes);

    await storage.deleteObject("images/sample.webp");
    expect(await storage.exists("images/sample.webp")).toBe(false);
    expect(await storage.getObject("images/sample.webp")).toBeNull();
  });

  it("FakeGitHubOAuthAdapter 应构造 PKCE 授权地址并区分邮箱已验证与未验证分支", async () => {
    const oauth = new FakeGitHubOAuthAdapter();
    const url = oauth.buildAuthorizationUrl({
      state: "st-1",
      codeChallenge: "ch-1",
      redirectUri: "http://localhost:3000/api/v1/auth/github/callback",
    });
    expect(url).toContain("code_challenge_method=S256");
    expect(url).toContain("state=st-1");

    oauth.registerCode("verified-code", {
      githubUserId: "1001",
      login: "dev1",
      email: "dev1@example.com",
      emailVerified: true,
    });
    oauth.registerCode("unverified-code", {
      githubUserId: "1002",
      login: "dev2",
      email: "dev2@example.com",
      emailVerified: false,
    });

    const p1 = await oauth.exchangeCodeForProfile({
      code: "verified-code",
      codeVerifier: "ver-1",
      redirectUri: "http://localhost:3000/cb",
    });
    expect(p1.emailVerified).toBe(true);

    const p2 = await oauth.exchangeCodeForProfile({
      code: "unverified-code",
      codeVerifier: "ver-2",
      redirectUri: "http://localhost:3000/cb",
    });
    expect(p2.emailVerified).toBe(false);
  });

  it("FakeTurnstileAdapter 应支持校验通过与拒绝分支", async () => {
    const turnstile = new FakeTurnstileAdapter();
    expect((await turnstile.verifyToken({ token: "ok-token" })).success).toBe(true);
    expect((await turnstile.verifyToken({ token: "invalid-token" })).success).toBe(false);

    turnstile.setForceFailAll(true);
    expect((await turnstile.verifyToken({ token: "ok-token" })).success).toBe(false);
  });
});
