import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapEmailDomainAllowlist } from "@/modules/identity";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractCookiePair(setCookies: string[], name: string): string {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim() ?? "";
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return "";
}

function getSetCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === "function") return h.getSetCookie();
  const s = res.headers.get("set-cookie");
  return s ? [s] : [];
}

describe("用户头像上传、更换、删除、SVG 拦截与安全分发 HTTP 集成测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_avatar_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool: Pool;
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    const db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "avatar-http",
        reason: "Avatar HTTP test",
        source: "test_setup",
      }
    );
    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    const keys = await redis.keys("*avatar*");
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit().catch(() => redis.disconnect());
    await pool?.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  it("完整闭环：上传 PNG 转 256×256 WebP、拦截伪装 SVG、ETag/304/nosniff/CSP、更换更新版本、删除恢复默认", async () => {
    const username = `av_${Date.now().toString(36).slice(-6)}`;
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.88.1.1",
      },
      body: JSON.stringify({
        email: `${username}@example.com`,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractCookiePair(getSetCookies(regRes), "hellopit_session");
    const regJson = (await regRes.json()) as { user: { publicId: string } };
    const publicId = regJson.user.publicId;

    await pool.query("UPDATE accounts SET email_verified_at = now() WHERE public_id = $1", [
      publicId,
    ]);

    // 0. 未登录与 CSRF 权限控制校验
    const unauthPost = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "POST",
      headers: { Origin: server.baseUrl },
      body: new FormData(),
    });
    expect(unauthPost.status).toBe(401);

    const unauthDel = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "DELETE",
      headers: { Origin: server.baseUrl },
    });
    expect(unauthDel.status).toBe(401);

    const badOriginPost = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "POST",
      headers: { Origin: "https://evil.example.org", Cookie: cookie },
      body: new FormData(),
    });
    expect(badOriginPost.status).toBe(403);

    // 1. 伪装 SVG、HTML 与超限（>2MB）上传被拦截（400）
    const svgForm = new FormData();
    svgForm.append(
      "file",
      new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], "evil.png", {
        type: "image/png",
      })
    );
    const svgRes = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie },
      body: svgForm,
    });
    expect(svgRes.status).toBe(400);

    const htmlForm = new FormData();
    htmlForm.append(
      "file",
      new File(["<!DOCTYPE html><html><body>xss</body></html>"], "evil.jpg", {
        type: "image/jpeg",
      })
    );
    const htmlRes = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie },
      body: htmlForm,
    });
    expect(htmlRes.status).toBe(400);

    const oversizeBytes = new Uint8Array(2 * 1024 * 1024 + 16);
    oversizeBytes[0] = 0x89;
    oversizeBytes[1] = 0x50;
    const bigForm = new FormData();
    bigForm.append("file", new File([oversizeBytes], "big.png", { type: "image/png" }));
    const bigRes = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie },
      body: bigForm,
    });
    expect(bigRes.status).toBe(400);

    // 2. 合法 PNG 上传自动重编码为 256×256 WebP
    const png1 = await sharp({
      create: { width: 400, height: 300, channels: 4, background: { r: 37, g: 99, b: 235, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const form1 = new FormData();
    form1.append("file", new File([new Uint8Array(png1)], "a1.png", { type: "image/png" }));
    const up1 = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie },
      body: form1,
    });
    expect(up1.status).toBe(200);
    const up1Json = (await up1.json()) as { ok: true; avatarUrl: string; version: string };
    expect(up1Json.avatarUrl).toContain(`/api/v1/users/avatar/${publicId}?v=${up1Json.version}`);

    // 3. 公开读取验证 Content-Type / 安全头 / ETag / 304
    const getRes = await fetch(`${server.baseUrl}${up1Json.avatarUrl}`);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toBe("image/webp");
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getRes.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(getRes.headers.get("cache-control")).toContain("immutable");
    const etag = getRes.headers.get("etag");
    expect(etag).toBe(`"${up1Json.version}"`);

    const meta = await sharp(Buffer.from(await getRes.arrayBuffer())).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(256);
    expect(meta.height).toBe(256);

    const notModifiedRes = await fetch(`${server.baseUrl}${up1Json.avatarUrl}`, {
      headers: { "If-None-Match": etag! },
    });
    expect(notModifiedRes.status).toBe(304);

    // 4. 公开个人主页 HTML 包含新头像 URL
    const profileRes = await fetch(`${server.baseUrl}/u/${username}`);
    expect(profileRes.status).toBe(200);
    expect(await profileRes.text()).toContain(up1Json.version);

    // 5. 更换头像后版本哈希变化
    const png2 = await sharp({
      create: { width: 320, height: 320, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const form2 = new FormData();
    form2.append("file", new File([new Uint8Array(png2)], "a2.png", { type: "image/png" }));
    const up2 = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie },
      body: form2,
    });
    expect(up2.status).toBe(200);
    const up2Json = (await up2.json()) as { version: string };
    expect(up2Json.version).not.toBe(up1Json.version);

    // 确认单行覆盖更新无历史垃圾行残留
    const rowCnt = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM account_avatars`
    );
    expect(rowCnt.rows[0]?.cnt).toBe("1");

    // 6. 删除头像恢复默认：公开头像接口返回 404 且 accounts.avatar_url 置空
    const delRes = await fetch(`${server.baseUrl}/api/v1/auth/avatar`, {
      method: "DELETE",
      headers: { Origin: server.baseUrl, Cookie: cookie },
    });
    expect(delRes.status).toBe(200);

    const accAfterDel = await pool.query<{ avatar_url: string | null }>(
      `SELECT avatar_url FROM accounts WHERE public_id = $1`,
      [publicId]
    );
    expect(accAfterDel.rows[0]?.avatar_url).toBeNull();

    const afterDelRes = await fetch(`${server.baseUrl}/api/v1/users/avatar/${publicId}`);
    expect(afterDelRes.status).toBe(404);
  });
});
