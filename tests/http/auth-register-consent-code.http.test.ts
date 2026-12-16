import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

interface CapturedMailPayload {
  to: string;
  subject: string;
  text: string;
}

describe("注册邮箱验证码与法律政策同意审计 HTTP 集成测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);
  const capturedMails: CapturedMailPayload[] = [];
  let mailSinkServer: http.Server;
  let mailSinkUrl = "";
  let server: RunningNextServer;

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_regcode_%'");
    const keys = [
      ...(await redis.keys("*10.22.*")),
      ...(await redis.keys("*http_regcode_%*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }

    mailSinkServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as CapturedMailPayload;
          capturedMails.push(body);
        } catch {
          // ignore malformed test payload
        }
        res.statusCode = 202;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ id: `sink-${capturedMails.length}` }));
      });
    });

    await new Promise<void>((resolve) => {
      mailSinkServer.listen(0, "127.0.0.1", () => {
        const addr = mailSinkServer.address();
        if (addr && typeof addr !== "string") {
          mailSinkUrl = `http://127.0.0.1:${addr.port}/send`;
        }
        resolve();
      });
    });

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        MAIL_TRANSPORT: "http",
        MAIL_HTTP_ENDPOINT: mailSinkUrl,
        MAIL_FROM: "noreply@example.com",
      },
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await new Promise<void>((resolve) => mailSinkServer.close(() => resolve()));
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_regcode_%'");
    const keys = [
      ...(await redis.keys("*10.22.*")),
      ...(await redis.keys("*http_regcode_%*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("1. send-code 严格校验邮箱白名单与 60s 冷却", async () => {
    const blockedRes = await fetch(`${server.baseUrl}/api/v1/auth/register/send-code`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.22.0.1",
      },
      body: JSON.stringify({ email: "http_regcode_blocked@not-allowed.invalid" }),
    });
    expect(blockedRes.status).toBe(403);

    const firstSend = await fetch(`${server.baseUrl}/api/v1/auth/register/send-code`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.22.0.2",
      },
      body: JSON.stringify({ email: "http_regcode_u1@example.com" }),
    });
    expect(firstSend.status).toBe(200);
    const sendBody = (await firstSend.json()) as { ok: boolean; cooldownSeconds: number };
    expect(sendBody.ok).toBe(true);
    expect(sendBody.cooldownSeconds).toBe(60);

    const secondSend = await fetch(`${server.baseUrl}/api/v1/auth/register/send-code`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.22.0.2",
      },
      body: JSON.stringify({ email: "http_regcode_u1@example.com" }),
    });
    expect(secondSend.status).toBe(429);
    const errBody = (await secondSend.json()) as { error?: { code?: string } };
    expect(errBody.error?.code).toBe("MAIL_COOLDOWN");
  });

  it("2. 未勾选条款返回 400 LEGAL_CONSENT_REQUIRED，携带正确验证码与条款同意后立即激活并留痕", async () => {
    const mail = capturedMails.find((m) => m.to === "http_regcode_u1@example.com");
    expect(mail).toBeDefined();
    const codeMatch = mail?.text.match(/(\d{6})/);
    expect(codeMatch?.[1]).toBeTruthy();
    const verificationCode = codeMatch![1]!;

    const omittedConsentRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.22.0.3",
      },
      body: JSON.stringify({
        email: "http_regcode_u1@example.com",
        username: "http_regcode_u1",
        password: "Password!234",
        turnstileToken: "local-pass",
        emailVerificationCode: verificationCode,
      }),
    });
    expect(omittedConsentRes.status).toBe(400);
    const omittedErr = (await omittedConsentRes.json()) as { error?: { code?: string } };
    expect(omittedErr.error?.code).toBe("LEGAL_CONSENT_REQUIRED");

    const missingConsentRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.22.0.3",
      },
      body: JSON.stringify({
        email: "http_regcode_u1@example.com",
        username: "http_regcode_u1",
        password: "Password!234",
        turnstileToken: "local-pass",
        emailVerificationCode: verificationCode,
        requireLegalConsent: true,
        acceptTermsOfService: true,
        acceptPrivacyPolicy: false,
      }),
    });
    expect(missingConsentRes.status).toBe(400);
    const consentErr = (await missingConsentRes.json()) as { error?: { code?: string } };
    expect(consentErr.error?.code).toBe("LEGAL_CONSENT_REQUIRED");

    const okRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.22.0.3",
      },
      body: JSON.stringify({
        email: "http_regcode_u1@example.com",
        username: "http_regcode_u1",
        password: "Password!234",
        turnstileToken: "local-pass",
        emailVerificationCode: verificationCode,
        requireLegalConsent: true,
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(okRes.status).toBe(201);
    const okBody = (await okRes.json()) as {
      user: { publicId: string; emailVerified: boolean; trustLevel: number };
    };
    expect(okBody.user.emailVerified).toBe(true);
    expect(okBody.user.trustLevel).toBe(0);

    const accRes = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE public_id = $1",
      [okBody.user.publicId]
    );
    const accountId = accRes.rows[0]?.id;
    expect(accountId).toBeGreaterThan(0);

    const legalRes = await pool.query<{ slug: string; action_context: string }>(
      `SELECT ld.slug, la.action_context
       FROM legal_acceptances la
       JOIN legal_documents ld ON ld.id = la.document_id
       WHERE la.account_id = $1
       ORDER BY ld.slug ASC`,
      [accountId]
    );
    expect(legalRes.rows.map((r) => r.slug)).toEqual([
      "acceptable-use-policy",
      "cookie-policy",
      "privacy-policy",
      "terms-of-service",
    ]);
    expect(legalRes.rows.every((r) => r.action_context === "registration")).toBe(true);
  });
});
