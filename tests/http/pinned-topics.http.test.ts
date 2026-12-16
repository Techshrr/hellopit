import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expireStalePinnedTopics } from "@/modules/discussion";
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

function getSetCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === "function") return h.getSetCookie();
  const s = res.headers.get("set-cookie");
  return s ? [s] : [];
}

function extractCookiePair(setCookies: string[], name: string): string {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim() ?? "";
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return "";
}

describe("多置顶聚合、权限边界、去重与到期清理 HTTP 集成测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_pinned_${crypto.randomBytes(4).toString("hex")}`;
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
        actorLabel: "pinned-http",
        reason: "Pinned topic integration test",
        source: "test_setup",
      }
    );
    await seedTaxonomy(db, {
      tabs: [
        { slug: "pin-tab-tech", name: "技术分类", sortOrder: 1 },
        { slug: "pin-tab-life", name: "分享分类", sortOrder: 2 },
      ],
      nodes: [
        {
          tabSlug: "pin-tab-tech",
          slug: "pin-node-dev",
          name: "开发版块",
          sortOrder: 1,
        },
        {
          tabSlug: "pin-tab-life",
          slug: "pin-node-chat",
          name: "交流版块",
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
    const keys = await redis.keys("*10.72.*");
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit();
    await pool?.end();
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await adminPool.end();
  });

  async function registerUser(
    username: string,
    ip: string,
    role: "member" | "moderator" | "admin" = "member"
  ) {
    const res = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": ip,
      },
      body: JSON.stringify({
        email: `${username}@example.com`,
        username,
        password: "Password!234",
        turnstileToken: "pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(res.status).toBe(201);
    const cookie = extractCookiePair(getSetCookies(res), "hellopit_session");
    const json = (await res.json()) as { user: { publicId: string } };
    await pool.query(
      "UPDATE accounts SET email_verified_at = now(), role = $1, trust_level = 3 WHERE public_id = $2",
      [role, json.user.publicId]
    );
    return { cookie, publicId: json.user.publicId };
  }

  async function createTopic(cookie: string, nodeSlug: string, title: string) {
    const res = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nodeSlug,
        title,
        bodyMarkdown: `${title} 正文内容。`,
      }),
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { topic: { publicId: string } };
    return json.topic.publicId;
  }

  it("验证全局与版块置顶权限、聚合排序、首页与版块去重、轮播渲染及过期清理", async () => {
    const mod = await registerUser("pin_mod", "10.72.0.1", "moderator");
    const admin = await registerUser("pin_admin", "10.72.0.2", "admin");

    const tGlobalHigh = await createTopic(admin.cookie, "pin-node-dev", "[PIN] 全站高优公告");
    const tGlobalLow = await createTopic(admin.cookie, "pin-node-chat", "[PIN] 全站常规公告");
    const tNodeOnly = await createTopic(mod.cookie, "pin-node-dev", "[PIN] 开发版块规范");
    const tNormal = await createTopic(mod.cookie, "pin-node-dev", "[PIN] 普通讨论帖");

    // 1. 初始 0 置顶时，轮播组件不占位，/api/v1/topics/pinned 返回空
    const emptyPinRes = await fetch(`${server.baseUrl}/api/v1/topics/pinned`);
    expect(emptyPinRes.status).toBe(200);
    expect(((await emptyPinRes.json()) as { items: unknown[] }).items).toEqual([]);
    const homeBefore = await (await fetch(`${server.baseUrl}/`)).text();
    expect(homeBefore).not.toContain('data-testid="pinned-carousel"');

    // 2. 版主禁止设置全站置顶（403），允许设置版块置顶
    const modGlobalAttempt = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${tNodeOnly}`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "pin",
          pinScope: "global",
          pinPriority: 10,
          reason: "尝试越权全站置顶",
        }),
      }
    );
    expect(modGlobalAttempt.status).toBe(403);

    const modNodePin = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${tNodeOnly}`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: mod.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "pin",
          pinScope: "node",
          pinPriority: 5,
          reason: "设置版块置顶",
        }),
      }
    );
    expect(modNodePin.status).toBe(200);

    // 3. 管理员设置两条全站置顶（含一条高权重与一条将过期）
    const pinGlobal1 = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${tGlobalHigh}`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: admin.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "pin",
          pinScope: "global",
          pinPriority: 100,
          reason: "全站高优公告",
        }),
      }
    );
    expect(pinGlobal1.status).toBe(200);

    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const pinGlobal2 = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${tGlobalLow}`,
      {
        method: "POST",
        headers: {
          Origin: server.baseUrl,
          Cookie: admin.cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "pin",
          pinScope: "global",
          pinPriority: 10,
          pinExpiresAt: futureIso,
          reason: "全站临时置顶",
        }),
      }
    );
    expect(pinGlobal2.status).toBe(200);

    // 4. 全站首页仅聚合 global 置顶并按优先级排序；版块页聚合 global 优先于 node
    const homePins = (
      (await (await fetch(`${server.baseUrl}/api/v1/topics/pinned`)).json()) as {
        items: Array<{ publicId: string; pinScope: string }>;
      }
    ).items;
    expect(homePins.map((p) => p.publicId)).toEqual([tGlobalHigh, tGlobalLow]);

    const nodePins = (
      (await (await fetch(`${server.baseUrl}/api/v1/topics/pinned?node=pin-node-dev`)).json()) as {
        items: Array<{ publicId: string; pinScope: string }>;
      }
    ).items;
    expect(nodePins.map((p) => p.publicId)).toEqual([tGlobalHigh, tGlobalLow, tNodeOnly]);

    // 5. 普通列表 excludePinned 去重，确保置顶帖绝不与下方列表重复出现
    const normalListJson = (await (
      await fetch(`${server.baseUrl}/api/v1/topics?node=pin-node-dev&excludePinned=true`)
    ).json()) as { items: Array<{ publicId: string }> };
    expect(normalListJson.items.map((x) => x.publicId)).toEqual([tNormal]);

    // 6. SSR 首页包含轮播标识且多置顶只渲染轮播；普通信息流 API 不含任何已置顶帖
    const homeHtml = await (await fetch(`${server.baseUrl}/`)).text();
    expect(homeHtml).toContain('data-testid="pinned-carousel"');
    expect(homeHtml).toContain('data-pinned-mode="carousel"');
    expect(homeHtml).toContain("1/2");
    expect(homeHtml).toContain(tGlobalHigh);
    const homeFeedJson = (await (
      await fetch(`${server.baseUrl}/api/v1/topics?excludePinned=true`)
    ).json()) as { items: Array<{ publicId: string }> };
    expect(homeFeedJson.items.some((x) => x.publicId === tGlobalHigh || x.publicId === tGlobalLow)).toBe(
      false
    );

    // 7. 模拟置顶到期并执行 Worker 过期清理函数
    await pool.query(
      "UPDATE topics SET pin_expires_at = NOW() - INTERVAL '1 minute' WHERE public_id = $1",
      [tGlobalLow]
    );
    const expiredRes = await expireStalePinnedTopics(createDatabase(pool));
    expect(expiredRes.expiredCount).toBe(1);
    expect(expiredRes.expiredTopics[0]?.publicId).toBe(tGlobalLow);

    // 此时全站仅剩 1 条置顶 -> 静态单行模式
    const homeHtmlSingle = await (await fetch(`${server.baseUrl}/`)).text();
    expect(homeHtmlSingle).toContain('data-pinned-mode="static"');
    expect(homeHtmlSingle).not.toContain("1/2");
  });
});
