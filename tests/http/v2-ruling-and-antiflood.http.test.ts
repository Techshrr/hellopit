import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapEmailDomainAllowlist } from "@/modules/identity";
import { seedTaxonomy } from "@/modules/taxonomy";
import { DEFAULT_ANTI_FLOOD_POLICY } from "@/shared/config/anti-flood";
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

describe("公开处罚公示页（/ruling）与词级防灌水（Anti Flood）HTTP 集成测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_http_ruling_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  let pool: Pool;
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;
  const shortKey = Date.now().toString(36).slice(-5);

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    pool = new Pool({ connectionString: scratchDbUrl });
    const db = createDatabase(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com"],
        actorLabel: "ruling-http",
        reason: "Ruling & Anti-Flood HTTP test",
        source: "test_setup",
      }
    );
    await seedTaxonomy(db, {
      tabs: [{ slug: "rf-tab", name: "公示测试频道", sortOrder: 1 }],
      nodes: [
        { tabSlug: "rf-tab", slug: "rf-general", name: "综合讨论", isTradeEnabled: false, sortOrder: 1 },
        { tabSlug: "rf-tab", slug: "rf-sandbox", name: "沙盒试验", isTradeEnabled: false, sortOrder: 2 },
      ],
    });
    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    const keys = [
      ...(await redis.keys("*anti_flood*")),
      ...(await redis.keys("*10.91.*")),
    ];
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

  async function registerVerified(prefix: string, ip: string, role: "member" | "admin") {
    const username = `rf_${prefix}_${shortKey}`;
    const email = `${username}@example.com`;
    const res = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({
        email,
        username,
        password: "Password123!",
        turnstileToken: "ok",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(res.status).toBe(201);
    const cookie = extractCookiePair(getSetCookies(res), "hellopit_session");
    const json = (await res.json()) as { user: { publicId: string } };
    await pool.query(
      `UPDATE accounts SET email_verified_at = now(), role = $1, trust_level = 2 WHERE public_id = $2`,
      [role, json.user.publicId]
    );
    return { username, email, cookie, publicId: json.user.publicId };
  }

  it("匿名访客可访问脱敏处罚公示；灌水回复触发 429 冷却，后台配置豁免版块后放行并记入审计", async () => {
    const admin = await registerVerified("adm", "10.91.1.1", "admin");
    const member = await registerVerified("mem", "10.91.1.2", "member");

    // 1. 会员在综合讨论与沙盒版块各发一帖
    const genTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: member.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "rf-general",
        title: "关于容器内存上限配置的技术讨论",
        bodyMarkdown: "分享一套在 Kubernetes 生产集群验证过的内存限制实践。",
      }),
    });
    expect(genTopicRes.status).toBe(201);
    const genTopic = (await genTopicRes.json()) as { topic: { publicId: string } };

    const sandboxTopicRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: member.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeSlug: "rf-sandbox",
        title: "沙盒回复规则测试帖",
        bodyMarkdown: "用于验证白名单豁免版块是否不受词级防灌水冷却影响。",
      }),
    });
    expect(sandboxTopicRes.status).toBe(201);
    const sandboxTopic = (await sandboxTopicRes.json()) as { topic: { publicId: string } };

    // 2. 管理员执行一次包含敏感邮箱与手机号理由的禁言/隐藏操作（通过 DB moderation_logs 核验真实同源脱敏公示）
    const hiddenReason = "测试处罚理由，含敏感联系 leak@example.com 与 13912345678，请勿公开";
    const adminAcc = await pool.query<{ id: number }>(
      "SELECT id FROM accounts WHERE public_id = $1",
      [admin.publicId]
    );
    const nodeRow = await pool.query<{ id: number }>(
      "SELECT id FROM nodes WHERE slug = 'rf-general'"
    );
    await pool.query(
      `INSERT INTO moderation_logs (public_id, actor_account_id, actor_role, action, target_type, target_public_id, node_id, before_state, after_state, reason)
       VALUES ($1, $2, 'admin', 'account_mute', 'account', $3, $4, 'none', 'muted', $5)`,
      ["rlg_test0001", adminAcc.rows[0]!.id, member.publicId, nodeRow.rows[0]!.id, hiddenReason]
    );

    // 3. 匿名访问 /api/v1/moderation/ruling 与 /ruling 页面：可见公示且零 PII 泄露
    const apiRulingRes = await fetch(`${server.baseUrl}/api/v1/moderation/ruling`);
    expect(apiRulingRes.status).toBe(200);
    const apiRulingJson = (await apiRulingRes.json()) as {
      items: Array<{
        publicId: string;
        action: string;
        targetRef: string;
        reasonSummary: string;
        actorRoleLabel: string;
      }>;
    };
    const found = apiRulingJson.items.find((it) => it.publicId === "rlg_test0001");
    expect(found).toBeDefined();
    expect(found?.action).toBe("account_mute");
    expect(found?.targetRef).toBe("已匿名处理");
    expect(found?.actorRoleLabel).toBe("平台管理员");
    expect(found?.reasonSummary).toContain("[邮箱已脱敏]");
    expect(found?.reasonSummary).toContain("[手机号已脱敏]");
    expect(found?.reasonSummary).not.toContain("leak@example.com");
    expect(found?.reasonSummary).not.toContain("13912345678");
    expect(JSON.stringify(found)).not.toContain(member.publicId);
    expect(JSON.stringify(found)).not.toContain(admin.publicId);

    const pageRes = await fetch(`${server.baseUrl}/ruling`);
    expect(pageRes.status).toBe(200);
    const pageHtml = await pageRes.text();
    expect(pageHtml).toContain("处罚公示");
    expect(pageHtml).not.toContain("leak@example.com");

    // 4. 回复「沙发」即时触发 429 ANTI_FLOOD_TRIGGERED
    const floodRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${genTopic.topic.publicId}/replies`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: member.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: "沙发" }),
      }
    );
    expect(floodRes.status).toBe(429);
    const floodJson = (await floodRes.json()) as { error: { code: string; message: string } };
    expect(floodJson.error.code).toBe("ANTI_FLOOD_TRIGGERED");
    expect(floodJson.error.message).toContain("沙发");

    // 5. 冷却期间再次发布正常回复 -> 429 ANTI_FLOOD_COOLDOWN
    const cooldownRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${genTopic.topic.publicId}/replies`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: member.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: "这是一条包含实际排查步骤的正常回复。" }),
      }
    );
    expect(cooldownRes.status).toBe(429);
    const cooldownJson = (await cooldownRes.json()) as { error: { code: string } };
    expect(cooldownJson.error.code).toBe("ANTI_FLOOD_COOLDOWN");

    // 6. 管理员重验证后通过 PATCH /api/v1/admin/configs 设置豁免版块 rf-sandbox
    const reauthRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: "Password123!" }),
    });
    expect(reauthRes.status).toBe(200);

    const cfgRes = await fetch(`${server.baseUrl}/api/v1/admin/configs`, {
      method: "PATCH",
      headers: { Origin: server.baseUrl, Cookie: admin.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        key: "anti_flood.policy",
        value: {
          ...DEFAULT_ANTI_FLOOD_POLICY,
          exemptNodeSlugs: ["rf-sandbox"],
        },
        reason: "将沙盒试验版块加入防灌水白名单",
      }),
    });
    expect(cfgRes.status).toBe(200);

    // 清除冷却键模拟冷却结束，再验证沙盒版块回复「沙发」直接放行且写有系统配置审计日志
    const coolKeys = await redis.keys("discussion:anti_flood:*");
    if (coolKeys.length > 0) await redis.del(...coolKeys);

    const exemptReplyRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${sandboxTopic.topic.publicId}/replies`,
      {
        method: "POST",
        headers: { Origin: server.baseUrl, Cookie: member.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: "沙发" }),
      }
    );
    expect(exemptReplyRes.status).toBe(201);

    const auditRows = await pool.query<{ action: string; target_public_id: string }>(
      "SELECT action, target_public_id FROM moderation_logs WHERE action = 'system_config_update' AND target_public_id = 'anti_flood.policy'"
    );
    expect(auditRows.rows.length).toBeGreaterThanOrEqual(1);
  });
});
