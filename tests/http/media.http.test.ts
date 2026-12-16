import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

describe("T08 真实 Next.js HTTP 图片上传门禁与 SVG 拦截测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query(
      "DELETE FROM media_assets WHERE uploader_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t08_%')"
    );
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t08_%'");
    const keys = [
      ...(await redis.keys("*10.81.*")),
      ...(await redis.keys("*http_t08_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();
    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        MEDIA_PUBLIC_BASE_URL: "https://cdn-isolated.hellopit.invalid",
      },
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("未验证邮箱上传返回 403 EMAIL_NOT_VERIFIED，验证后上传 PNG 返回 201 隔离域名 WebP，伪装 SVG 返回 400", async () => {
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.81.0.1",
      },
      body: JSON.stringify({
        email: "http_t08_u1@example.com",
        username: "http_t08_u1",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));
    const regJson = (await regRes.json()) as { user: { publicId: string } };

    const pngBuf = await sharp({
      create: { width: 20, height: 20, channels: 3, background: { r: 255, g: 100, b: 0 } },
    })
      .png()
      .toBuffer();

    // 1. 未验证账户上传图片被 T04 门禁拦截返回 403 EMAIL_NOT_VERIFIED
    const unverifiedForm = new FormData();
    unverifiedForm.append("file", new Blob([new Uint8Array(pngBuf)], { type: "image/png" }), "test.png");
    const unverifiedUpload = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie, "x-real-ip": "10.81.0.2" },
      body: unverifiedForm,
    });
    expect(unverifiedUpload.status).toBe(403);
    const unverifiedErr = (await unverifiedUpload.json()) as { error: { code: string } };
    expect(unverifiedErr.error.code).toBe("EMAIL_NOT_VERIFIED");

    // 激活账户邮箱
    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW() WHERE public_id = $1",
      [regJson.user.publicId]
    );

    // 2. 跨站 Origin 必须拒绝（403）
    const crossForm = new FormData();
    crossForm.append("file", new Blob([new Uint8Array(pngBuf)], { type: "image/png" }), "test.png");
    const crossRes = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: "https://evil.example", Cookie: cookie },
      body: crossForm,
    });
    expect(crossRes.status).toBe(403);

    // 3. 伪装为 image/png 的 SVG 必须拦截（400）
    const svgForm = new FormData();
    svgForm.append(
      "file",
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], {
        type: "image/png",
      }),
      "evil.png"
    );
    const svgRes = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie, "x-real-ip": "10.81.0.3" },
      body: svgForm,
    });
    expect(svgRes.status).toBe(400);

    // 4. 合法 PNG 上传成功返回 201，且返回隔离 Origin 的 WebP URL
    const okForm = new FormData();
    okForm.append("file", new Blob([new Uint8Array(pngBuf)], { type: "image/png" }), "ok.png");
    const okRes = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie, "x-real-ip": "10.81.0.4" },
      body: okForm,
    });
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as {
      asset: { publicId: string; url: string; contentType: string; width: number; height: number };
    };
    expect(okJson.asset.publicId).toHaveLength(12);
    expect(okJson.asset.contentType).toBe("image/webp");
    expect(okJson.asset.url.startsWith("https://cdn-isolated.hellopit.invalid/")).toBe(true);
    expect(okJson.asset.width).toBe(20);
    expect(okJson.asset.height).toBe(20);
  });
});
