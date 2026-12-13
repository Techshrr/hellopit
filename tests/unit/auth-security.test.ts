import net from "node:net";
import { NextResponse } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { isValidUsername } from "@/modules/identity";
import { SmtpMailAdapter } from "@/shared/adapters";
import { resetEnvCache } from "@/shared/env";
import {
  generateOpaqueToken,
  hashPassword,
  hashSecretToken,
  setSessionCookie,
  verifyCsrfRequest,
  verifyPassword,
} from "@/shared/security";

describe("T03 认证安全基线单元测试", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    resetEnvCache();
  });

  it("Argon2id 密码哈希应输出 PHC 格式并正确校验匹配与不匹配密码", async () => {
    const hash = await hashPassword("SuperSecret!2026");
    expect(hash.startsWith("$argon2id$v=19$")).toBe(true);
    expect(await verifyPassword("SuperSecret!2026", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword!2026", hash)).toBe(false);
    expect(await verifyPassword("SuperSecret!2026", "malformed-hash")).toBe(false);
  });

  it("不透明令牌与 SHA-256 哈希摘要应满足高熵且原文不可逆", () => {
    const t1 = generateOpaqueToken(32);
    const t2 = generateOpaqueToken(32);
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    const h1 = hashSecretToken(t1);
    expect(h1).toHaveLength(64);
    expect(h1).not.toContain(t1);
    expect(hashSecretToken(t1)).toBe(h1);
  });

  it("用户名校验应严格遵守 3–20 位 ASCII 字母、数字与下划线规则", () => {
    expect(isValidUsername("abc")).toBe(true);
    expect(isValidUsername("User_2026_hello_pit1")).toBe(true);
    expect(isValidUsername("ab")).toBe(false);
    expect(isValidUsername("a".repeat(21))).toBe(false);
    expect(isValidUsername("bad-name")).toBe(false);
    expect(isValidUsername("中文用户")).toBe(false);
    expect(isValidUsername("has space")).toBe(false);
  });

  it("CSRF 防护应拒绝 GET、非 JSON Content-Type 及跨站/缺失 Origin", () => {
    const allowedOrigin = "https://hellopit.example";

    expect(
      verifyCsrfRequest(
        new Request("https://hellopit.example/api/v1/auth/logout", {
          method: "GET",
          headers: { Origin: allowedOrigin, "Content-Type": "application/json" },
        }),
        { allowedOrigin }
      ).ok
    ).toBe(false);

    const badContentType = verifyCsrfRequest(
      new Request("https://hellopit.example/api/v1/auth/login", {
        method: "POST",
        headers: {
          Origin: allowedOrigin,
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }),
      { allowedOrigin }
    );
    expect(badContentType.ok).toBe(false);
    if (!badContentType.ok) expect(badContentType.status).toBe(415);

    const evilOrigin = verifyCsrfRequest(
      new Request("https://hellopit.example/api/v1/auth/login", {
        method: "POST",
        headers: {
          Origin: "https://attacker.example",
          "Content-Type": "application/json",
        },
      }),
      { allowedOrigin }
    );
    expect(evilOrigin.ok).toBe(false);
    if (!evilOrigin.ok) expect(evilOrigin.status).toBe(403);

    const missingOrigin = verifyCsrfRequest(
      new Request("https://hellopit.example/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
      { allowedOrigin }
    );
    expect(missingOrigin.ok).toBe(false);

    const validSameOrigin = verifyCsrfRequest(
      new Request("https://hellopit.example/api/v1/auth/login", {
        method: "POST",
        headers: {
          Origin: allowedOrigin,
          "Content-Type": "application/json; charset=utf-8",
        },
      }),
      { allowedOrigin }
    );
    expect(validSameOrigin.ok).toBe(true);
  });

  it("HTTPS 环境或开启 AUTH_COOKIE_SECURE 时 Session Cookie 应附带 HttpOnly、SameSite=Lax 与 Secure", () => {
    process.env.APP_URL = "https://hellopit.example";
    delete process.env.AUTH_COOKIE_SECURE;
    resetEnvCache();

    const res = NextResponse.json({ ok: true });
    setSessionCookie(res, "opaque-token-sample", new Date(Date.now() + 60_000));
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie).toContain("Secure");
  });

  it("SmtpMailAdapter 应支持标准 SMTP 握手、AUTH PLAIN 与邮件投递", async () => {
    const receivedData: string[] = [];
    let authCommand = "";

    const smtpServer = net.createServer((socket) => {
      let inData = false;
      let buffer = "";
      socket.write("220 mock-smtp.local ESMTP\r\n");

      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        while (true) {
          const idx = buffer.indexOf("\r\n");
          if (idx === -1) break;
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);

          if (inData) {
            if (line === ".") {
              inData = false;
              socket.write("250 2.0.0 OK queued\r\n");
            } else {
              receivedData.push(line);
            }
            continue;
          }

          if (line.startsWith("EHLO")) {
            socket.write("250-mock-smtp.local\r\n250 AUTH PLAIN\r\n");
          } else if (line.startsWith("AUTH PLAIN")) {
            authCommand = line;
            socket.write("235 2.7.0 Authentication successful\r\n");
          } else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:")) {
            socket.write("250 OK\r\n");
          } else if (line === "DATA") {
            inData = true;
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          } else if (line === "QUIT") {
            socket.write("221 Bye\r\n");
            socket.end();
          }
        }
      });
    });

    await new Promise<void>((resolve) => smtpServer.listen(0, "127.0.0.1", resolve));
    const addr = smtpServer.address() as net.AddressInfo;

    try {
      const adapter = new SmtpMailAdapter({
        host: "127.0.0.1",
        port: addr.port,
        from: "HelloPit <noreply@hellopit.local>",
        user: "smtp-user",
        pass: "smtp-pass",
        secure: false,
      });

      const res = await adapter.send({
        to: "member@example.com",
        subject: "测试 SMTP 邮件",
        text: "正文第一行\n.以点开头的行",
      });

      expect(res.accepted).toBe(true);
      expect(authCommand).toContain("AUTH PLAIN ");
      expect(receivedData.join("\n")).toContain("To: member@example.com");
      expect(receivedData).toContain("..以点开头的行");
    } finally {
      await new Promise<void>((resolve) => smtpServer.close(() => resolve()));
    }
  });
});
