import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapEmailDomainAllowlist } from "@/modules/identity";
import { seedTaxonomy } from "@/modules/taxonomy";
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

describe("网站动态品牌资产管理 HTTP 集成测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_branding_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool: Pool;
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    const db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    await redis.del("site:branding:meta:v1");
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "branding-http",
        reason: "HTTP branding integration test",
        source: "test_setup",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "brand-tab", name: "技术频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "brand-tab",
          slug: "brand-node",
          name: "基础讨论",
          isTradeEnabled: false,
          sortOrder: 1,
        },
      ],
    });
    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await redis.del("site:branding:meta:v1");
    const keys = await redis.keys("*10.58.*");
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit();
    await pool?.end();
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await adminPool.end();
  });

  async function registerUser(
    username: string,
    ip: string,
    role: "member" | "admin" = "member"
  ) {
    const email = `${username}@example.com`;
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "X-Forwarded-For": ip,
      },
      body: JSON.stringify({
        email,
        username,
        password: "Password!234",
        turnstileToken: "pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractCookiePair(getSetCookies(regRes), "hellopit_session");
    const regJson = (await regRes.json()) as { user: { publicId: string } };
    await pool.query(
      "UPDATE accounts SET email_verified_at = now(), role = $1 WHERE public_id = $2",
      [role, regJson.user.publicId]
    );
    return { cookie, publicId: regJson.user.publicId };
  }

  it("覆盖权限拦截、CSRF 防护、PNG 上传/读取 ETag/304/安全头、首页即时生效、恢复默认与审计留痕", async () => {
    const member = await registerUser("brand_mem", "10.58.0.1", "member");
    const admin = await registerUser("brand_adm", "10.58.0.2", "admin");

    const logoPng = await sharp({
      create: { width: 180, height: 48, channels: 4, background: { r: 59, g: 91, b: 219, alpha: 1 } },
    })
      .png()
      .toBuffer();

    // 1. 匿名与普通成员均被 401/403 拒绝
    const anonForm = new FormData();
    anonForm.append("slot", "logo_light");
    anonForm.append("file", new Blob([new Uint8Array(logoPng)], { type: "image/png" }), "logo.png");
    const anonPost = await fetch(`${server.baseUrl}/api/v1/admin/branding/assets`, {
      method: "POST",
      headers: { Origin: server.baseUrl },
      body: anonForm,
    });
    expect(anonPost.status).toBe(401);

    const memForm = new FormData();
    memForm.append("slot", "logo_light");
    memForm.append("file", new Blob([new Uint8Array(logoPng)], { type: "image/png" }), "logo.png");
    const memPost = await fetch(`${server.baseUrl}/api/v1/admin/branding/assets`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: member.cookie },
      body: memForm,
    });
    expect(memPost.status).toBe(403);

    // 2. CSRF 跨站 Origin 拦截
    const evilForm = new FormData();
    evilForm.append("slot", "logo_light");
    evilForm.append("file", new Blob([new Uint8Array(logoPng)], { type: "image/png" }), "logo.png");
    const evilOriginPost = await fetch(`${server.baseUrl}/api/v1/admin/branding/assets`, {
      method: "POST",
      headers: { Origin: "https://evil.example", Cookie: admin.cookie },
      body: evilForm,
    });
    expect(evilOriginPost.status).toBe(403);

    // 3. 拒绝伪装 SVG
    const svgForm = new FormData();
    svgForm.append("slot", "logo_light");
    svgForm.append(
      "file",
      new Blob(["<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"], {
        type: "image/svg+xml",
      }),
      "logo.svg"
    );
    const svgRes = await fetch(`${server.baseUrl}/api/v1/admin/branding/assets`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie },
      body: svgForm,
    });
    expect(svgRes.status).toBe(400);

    // 4. Admin 上传有效 PNG 亮色标志
    const uploadForm = new FormData();
    uploadForm.append("slot", "logo_light");
    uploadForm.append("file", new Blob([new Uint8Array(logoPng)], { type: "image/png" }), "logo.png");
    const uploadRes = await fetch(`${server.baseUrl}/api/v1/admin/branding/assets`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie },
      body: uploadForm,
    });
    expect(uploadRes.status).toBe(201);
    const uploadJson = (await uploadRes.json()) as {
      asset: { slot: string; version: string; url: string; width: number; height: number };
      branding: { assets: Record<string, { url: string } | null> };
    };
    expect(uploadJson.asset.slot).toBe("logo_light");
    expect(uploadJson.asset.width).toBe(180);
    expect(uploadJson.asset.height).toBe(48);
    expect(uploadJson.branding.assets.logo_light?.url).toBe(uploadJson.asset.url);

    // 5. 公开元数据接口与二进制接口返回强缓存与安全响应头，且支持 ETag 304
    const metaRes = await fetch(`${server.baseUrl}/api/v1/branding`);
    expect(metaRes.status).toBe(200);
    const metaJson = (await metaRes.json()) as {
      branding: { assets: Record<string, { url: string } | null> };
    };
    expect(metaJson.branding.assets.logo_light?.url).toBe(uploadJson.asset.url);

    const binRes = await fetch(`${server.baseUrl}${uploadJson.asset.url}`);
    expect(binRes.status).toBe(200);
    expect(binRes.headers.get("content-type")).toBe("image/png");
    expect(binRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(binRes.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(binRes.headers.get("cache-control")).toContain("immutable");
    const etag = binRes.headers.get("etag");
    expect(etag).toBeTruthy();

    const notModifiedRes = await fetch(`${server.baseUrl}${uploadJson.asset.url}`, {
      headers: { "If-None-Match": etag! },
    });
    expect(notModifiedRes.status).toBe(304);

    // 6. 首页 SSR 立即包含自定义标志 URL（无需重启/构建）
    const homeRes = await fetch(`${server.baseUrl}/`);
    expect(homeRes.status).toBe(200);
    expect(await homeRes.text()).toContain(uploadJson.asset.url);

    // 7. 重置恢复默认标识并校验审计日志
    const resetRes = await fetch(`${server.baseUrl}/api/v1/admin/branding/assets/logo_light`, {
      method: "DELETE",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie },
    });
    expect(resetRes.status).toBe(200);
    const resetJson = (await resetRes.json()) as {
      branding: { assets: Record<string, unknown> };
    };
    expect(resetJson.branding.assets.logo_light).toBeNull();

    const binAfterReset = await fetch(`${server.baseUrl}/api/v1/branding/assets/logo_light`);
    expect(binAfterReset.status).toBe(404);

    const logsRes = await fetch(`${server.baseUrl}/api/v1/moderation/logs?targetType=config`, {
      headers: { Cookie: admin.cookie },
    });
    expect(logsRes.status).toBe(200);
    const logsText = await logsRes.text();
    expect(logsText).toContain("branding_asset_updated");
    expect(logsText).toContain("branding_asset_reset");

    // 8. 网站基本信息与 SEO 配置持久化、首页即时生效与恢复默认
    const memSettingsRes = await fetch(`${server.baseUrl}/api/v1/admin/branding/settings`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        Cookie: member.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        siteName: "HackSite",
        shortName: "Hack",
        tagline: "hack",
        description: "hack",
        copyright: "© 2026 Hack",
        seoTitleTemplate: "{title} — {siteName}",
      }),
    });
    expect(memSettingsRes.status).toBe(403);

    const saveSettingsRes = await fetch(`${server.baseUrl}/api/v1/admin/branding/settings`, {
      method: "PATCH",
      headers: {
        Origin: server.baseUrl,
        Cookie: admin.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        siteName: "HelloPit CustomHub",
        shortName: "CustomHub",
        tagline: "定制化品牌副标题验证",
        description: "持久化的站点简介验证",
        copyright: "© 2026 CustomHub Ltd.",
        contactEmail: "hello@example.com",
        contactUrl: "/help#contact",
        seoTitleTemplate: "{title} · {siteName}",
        seoKeywords: "CustomHub,Tech",
        seoDescription: "CustomHub SEO Description",
      }),
    });
    expect(saveSettingsRes.status).toBe(200);
    const homeAfterSettings = await (await fetch(`${server.baseUrl}/`)).text();
    expect(homeAfterSettings).toContain("HelloPit CustomHub");
    expect(homeAfterSettings).toContain("© 2026 CustomHub Ltd.");

    const resetSettingsRes = await fetch(`${server.baseUrl}/api/v1/admin/branding/settings`, {
      method: "DELETE",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie },
    });
    expect(resetSettingsRes.status).toBe(200);
    const homeAfterReset = await (await fetch(`${server.baseUrl}/`)).text();
    expect(homeAfterReset).toContain("© 2026 HelloPit");
  });
});
