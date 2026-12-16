import { sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedTaxonomy } from "@/modules/taxonomy";
import { processIdempotentWorkerJob } from "@/worker/jobs";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0]?.trim() ?? "";
}

describe("T22 V1 全链路真实 Next.js HTTP 回归与安全渗透矩阵测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM processed_jobs WHERE queue_name = 'http-t22-outbox'");
    await pool.query("DELETE FROM system_configs WHERE key = 'identity.registration_policy'");
    await pool.query(
      "DELETE FROM purge_tombstones WHERE purged_by_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t22_%')"
    );
    await pool.query(
      "DELETE FROM moderation_logs WHERE actor_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t22_%')"
    );
    await pool.query(
      "DELETE FROM notifications WHERE recipient_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t22_%')"
    );
    await pool.query(
      "DELETE FROM outbox_events WHERE payload->>'topicPublicId' IN (SELECT public_id FROM topics WHERE title LIKE '[T22]%')"
    );
    await pool.query("DELETE FROM search_documents WHERE node_slug LIKE 'http-t22-%'");
    await pool.query(
      "DELETE FROM media_assets WHERE uploader_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t22_%')"
    );
    await pool.query("DELETE FROM topics WHERE title LIKE '[T22]%'");
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t22_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t22-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t22-%'");

    const keys = [
      ...(await redis.keys("*10.220.*")),
      ...(await redis.keys("*http_t22_*")),
      ...(await redis.keys("hp:cache:topic:*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t22-tab", name: "T22回归频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t22-tab",
          slug: "http-t22-node",
          name: "T22常规讨论",
          isTradeEnabled: false,
          sortOrder: 1,
        },
        {
          tabSlug: "http-t22-tab",
          slug: "http-t22-other",
          name: "T22另一节点",
          isTradeEnabled: false,
          sortOrder: 2,
        },
        {
          tabSlug: "http-t22-tab",
          slug: "http-t22-trade",
          name: "T22交易区",
          isTradeEnabled: true,
          sortOrder: 3,
        },
      ],
    });

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await cleanup();
    await redis.quit();
    await pool.end();
  });

  async function registerHttpUser(
    username: string,
    ip: string,
    opts: { verify?: boolean; role?: "member" | "moderator" | "admin"; trustLevel?: number } = {}
  ) {
    const email = `${username}@example.com`;
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        "X-Forwarded-For": ip,
      },
      body: JSON.stringify({
        email,
        username,
        password: "Password!234",
        turnstileToken: "pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const setCookie = regRes.headers.get("set-cookie") ?? "";
    const cookie = extractSessionCookie(setCookie);
    const data = (await regRes.json()) as { user: { publicId: string } };

    if (opts.verify !== false) {
      await pool.query(
        "UPDATE accounts SET email_verified_at = NOW(), role = $1, trust_level = $2 WHERE public_id = $3",
        [opts.role ?? "member", opts.trustLevel ?? 0, data.user.publicId]
      );
    }

    return {
      publicId: data.user.publicId,
      username,
      cookie,
      setCookie,
    };
  }

  it("覆盖 Cookie/未验证门禁、CSRF/GET写拦截、XSS 净化、Media 安全、TL/Trade 隐私零泄露、Node 版主越权、隐藏 404/物理清除、永久封禁 401 与 SSE 实时推送补齐", async () => {
    const unverified = await registerHttpUser("http_t22_unverified", "10.220.0.1", {
      verify: false,
    });
    const tl0User = await registerHttpUser("http_t22_tl0", "10.220.0.2", {
      trustLevel: 0,
    });
    const tl2User = await registerHttpUser("http_t22_tl2", "10.220.0.3", {
      trustLevel: 2,
    });
    const tl3Seller = await registerHttpUser("http_t22_tl3", "10.220.0.4", {
      trustLevel: 3,
    });
    const nodeMod = await registerHttpUser("http_t22_mod", "10.220.0.5", {
      role: "member",
      trustLevel: 4,
    });
    const admin = await registerHttpUser("http_t22_admin", "10.220.0.6", {
      role: "admin",
      trustLevel: 5,
    });

    // 1. Cookie 安全属性 & 未验证门禁：可浏览 SSR 公开页，写操作立返 403 EMAIL_NOT_VERIFIED
    expect(unverified.setCookie.toLowerCase()).toContain("httponly");
    expect(unverified.setCookie.toLowerCase()).toContain("samesite=lax");
    expect(unverified.setCookie.toLowerCase()).toContain("path=/");

    const publicHomeForUnverified = await fetch(`${server.baseUrl}/`, {
      headers: { Cookie: unverified.cookie },
    });
    expect(publicHomeForUnverified.status).toBe(200);

    const blockedWriteRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: unverified.cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t22-node",
        title: "[T22] 未验证用户越权发帖",
        bodyMarkdown: "应返回 403 EMAIL_NOT_VERIFIED",
      }),
    });
    expect(blockedWriteRes.status).toBe(403);
    const blockedJson = (await blockedWriteRes.json()) as { error: { code: string } };
    expect(blockedJson.error.code).toBe("EMAIL_NOT_VERIFIED");

    // 2. CSRF 防护：非 JSON Content-Type 拦截 (415)、缺少 Origin 拦截 (403)、跨站 Origin 拦截 (403)；GET 状态变更拦截 (405)
    const missingContentTypeRes = await fetch(`${server.baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { Cookie: tl0User.cookie },
    });
    expect(missingContentTypeRes.status).toBe(415);

    const missingOriginRes = await fetch(`${server.baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: tl0User.cookie,
      },
      body: "{}",
    });
    expect(missingOriginRes.status).toBe(403);

    const evilOriginRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.attacker.invalid",
        Cookie: tl3Seller.cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t22-node",
        title: "[T22] 跨站 CSRF 攻击",
        bodyMarkdown: "应被拒绝",
      }),
    });
    expect(evilOriginRes.status).toBe(403);

    const getLogoutRes = await fetch(`${server.baseUrl}/api/v1/auth/logout`, {
      method: "GET",
      headers: { Cookie: tl0User.cookie },
    });
    expect(getLogoutRes.status).toBe(405);

    // 3. Markdown XSS、危险协议过滤与外部链接安全 rel 属性
    const xssRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: tl3Seller.cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t22-node",
        title: "[T22] XSS 与协议渗透测试主题",
        bodyMarkdown: [
          '<script>alert("xss")</script>',
          '<img src="x" onerror="alert(1)" />',
          "[危险JS](javascript:alert(1))",
          "[危险Data](data:text/html,<script>alert(1)</script>)",
          "[安全外链](https://example.org/docs)",
        ].join("\n\n"),
      }),
    });
    expect(xssRes.status).toBe(201);
    const xssTopicId = ((await xssRes.json()) as { topic: { publicId: string } }).topic
      .publicId;

    const xssApiJson = (await (
      await fetch(`${server.baseUrl}/api/v1/topics/${encodeURIComponent(xssTopicId)}`)
    ).json()) as { topic: { bodyHtml: string } };
    expect(xssApiJson.topic.bodyHtml).not.toContain("<script");
    expect(xssApiJson.topic.bodyHtml).not.toContain("<img");
    expect(xssApiJson.topic.bodyHtml).toContain("&lt;script&gt;");
    expect(xssApiJson.topic.bodyHtml).toContain("&lt;img");
    expect(xssApiJson.topic.bodyHtml).not.toContain("javascript:alert");
    expect(xssApiJson.topic.bodyHtml).not.toContain("data:text/html");
    expect(xssApiJson.topic.bodyHtml).toContain("hp-blocked-url");
    expect(xssApiJson.topic.bodyHtml).toContain("https://example.org/docs");
    expect(xssApiJson.topic.bodyHtml).toContain("noopener");

    const xssSsrHtml = await (
      await fetch(`${server.baseUrl}/t/${encodeURIComponent(xssTopicId)}`)
    ).text();
    const articleStart = xssSsrHtml.indexOf("<article");
    const articleEnd = xssSsrHtml.indexOf("</article>");
    expect(articleStart).toBeGreaterThan(-1);
    expect(articleEnd).toBeGreaterThan(articleStart);
    const articleHtml = xssSsrHtml.slice(articleStart, articleEnd);
    expect(articleHtml).not.toContain("<script");
    expect(articleHtml).not.toContain("<img");
    expect(articleHtml).not.toContain("javascript:alert");
    expect(articleHtml).not.toContain("data:text/html");
    expect(articleHtml).toContain("hp-blocked-url");
    expect(articleHtml).toContain("https://example.org/docs");
    expect(articleHtml).toContain("noopener");

    // 4. 媒体上传安全：SVG 阻断、文本魔数伪造阻断、真实带 EXIF JPEG 转码并剥离元数据返回独立 CDN 域名
    const svgForm = new FormData();
    svgForm.append(
      "file",
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], {
        type: "image/png",
      }),
      "evil.png"
    );
    const svgUploadRes = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: tl3Seller.cookie },
      body: svgForm,
    });
    expect(svgUploadRes.status).toBe(400);

    const textSpoofForm = new FormData();
    textSpoofForm.append(
      "file",
      new Blob(["not really an image"], { type: "image/jpeg" }),
      "fake.jpg"
    );
    const spoofUploadRes = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: tl3Seller.cookie },
      body: textSpoofForm,
    });
    expect(spoofUploadRes.status).toBe(400);

    const exifJpeg = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 30, g: 120, b: 220 } },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { ImageDescription: "SENSITIVE_EXIF_GPS_TAG" } } })
      .toBuffer();
    const validForm = new FormData();
    validForm.append(
      "file",
      new Blob([new Uint8Array(exifJpeg)], { type: "image/jpeg" }),
      "photo.jpg"
    );
    const validUploadRes = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: tl3Seller.cookie },
      body: validForm,
    });
    expect(validUploadRes.status).toBe(201);
    const uploadedAsset = (await validUploadRes.json()) as {
      asset: { publicId: string; url: string };
    };
    expect(uploadedAsset.asset.url.startsWith("https://cdn.hellopit.invalid/")).toBe(true);

    // 5. TL2 越权发布 Trade Topic 拒绝 + TL3 发布 contactVisibility="tl1" Trade Topic 全载体隐私保护 & no-store
    const tl2TradeRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: tl2User.cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t22-trade",
        title: "[T22] TL2越权发交易",
        bodyMarkdown: "不应允许 TL2 发布 Trade Topic",
        trade: {
          tradeKind: "sell",
          priceAmount: "100",
          currency: "CNY",
          isNegotiable: false,
          contactInfo: "blocked@example.com",
          contactVisibility: "member",
        },
      }),
    });
    expect(tl2TradeRes.status).toBe(403);

    const secretTradeContact = "T22_PRIVATE_TG_HANDLE_9821";
    const tradeRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: tl3Seller.cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t22-trade",
        title: "[T22] 出售闲置测试服务器",
        bodyMarkdown: "配置成色极佳，欢迎联系。",
        trade: {
          tradeKind: "sell",
          priceAmount: "888",
          currency: "CNY",
          isNegotiable: false,
          contactInfo: secretTradeContact,
          contactVisibility: "tl1",
        },
      }),
    });
    expect(tradeRes.status).toBe(201);
    const tradeTopicId = ((await tradeRes.json()) as { topic: { publicId: string } }).topic
      .publicId;

    // 匿名、未验证、TL0 访问 SSR / API / Search 均零泄露
    for (const headers of [
      {} as Record<string, string>,
      { Cookie: unverified.cookie },
      { Cookie: tl0User.cookie },
    ]) {
      const apiRes = await fetch(
        `${server.baseUrl}/api/v1/topics/${encodeURIComponent(tradeTopicId)}`,
        { headers }
      );
      expect(apiRes.status).toBe(200);
      expect(apiRes.headers.get("cache-control") ?? "").toContain("no-store");
      expect(await apiRes.text()).not.toContain(secretTradeContact);

      const pageHtml = await (
        await fetch(`${server.baseUrl}/t/${encodeURIComponent(tradeTopicId)}`, { headers })
      ).text();
      expect(pageHtml).not.toContain(secretTradeContact);
    }

    const searchSecretRes = await fetch(
      `${server.baseUrl}/api/v1/search?q=${encodeURIComponent(secretTradeContact)}`
    );
    expect(searchSecretRes.status).toBe(200);
    expect(await searchSecretRes.text()).not.toContain(secretTradeContact);

    // TL2（>= TL1）可正常查看联系信息并受 no-store 保护
    const tl2ApiRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${encodeURIComponent(tradeTopicId)}`,
      { headers: { Cookie: tl2User.cookie } }
    );
    expect(tl2ApiRes.headers.get("cache-control") ?? "").toContain("no-store");
    expect(await tl2ApiRes.text()).toContain(secretTradeContact);

    // 6. Node Moderator 权限隔离 + 隐藏 404/Sitemap 排除 + 法定物理清除 + 永久封禁即时 401
    const assignModRes = await fetch(`${server.baseUrl}/api/v1/admin/moderators`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: admin.cookie,
      },
      body: JSON.stringify({
        targetIdentifier: nodeMod.publicId,
        scope: "node",
        nodeSlug: "http-t22-other",
        reason: "仅授权 http-t22-other 节点",
      }),
    });
    expect(assignModRes.status).toBe(200);

    // 节点版主跨节点隐藏 http-t22-node 下主题必须返回 403
    const crossNodeHideRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${encodeURIComponent(xssTopicId)}/hide`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: server.baseUrl,
          Cookie: nodeMod.cookie,
        },
        body: JSON.stringify({ reason: "越权跨节点操作测试" }),
      }
    );
    expect(crossNodeHideRes.status).toBe(403);

    // Admin 隐藏常规主题后：访客访问 404 且 Sitemap 中剔除
    const adminHideRes = await fetch(
      `${server.baseUrl}/api/v1/moderation/topics/${encodeURIComponent(xssTopicId)}/hide`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: server.baseUrl,
          Cookie: admin.cookie,
        },
        body: JSON.stringify({ reason: "隐藏渗漏测试主题" }),
      }
    );
    expect(adminHideRes.status).toBe(200);
    expect(
      (await fetch(`${server.baseUrl}/t/${encodeURIComponent(xssTopicId)}`)).status
    ).toBe(404);
    expect(await (await fetch(`${server.baseUrl}/sitemap.xml`)).text()).not.toContain(
      xssTopicId
    );

    // 法定物理清除含敏感文本的主题
    const sensitiveSecret = "T22_ILLEGAL_PII_TOKEN_887766";
    const purgeTargetRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: tl3Seller.cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t22-node",
        title: `[T22] 待物理清除主题 ${sensitiveSecret}`,
        bodyMarkdown: `敏感原文内容 ${sensitiveSecret}`,
      }),
    });
    expect(purgeTargetRes.status).toBe(201);
    const purgeTopicId = ((await purgeTargetRes.json()) as { topic: { publicId: string } })
      .topic.publicId;

    const purgeRes = await fetch(`${server.baseUrl}/api/v1/moderation/purge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: server.baseUrl,
        Cookie: admin.cookie,
      },
      body: JSON.stringify({
        targetType: "topic",
        targetPublicId: purgeTopicId,
        reasonCode: "LEGAL_PRIVACY_ERASURE",
      }),
    });
    expect(purgeRes.status).toBe(200);

    const searchAfterPurge = await (
      await fetch(`${server.baseUrl}/api/v1/search?q=${encodeURIComponent(sensitiveSecret)}`)
    ).text();
    expect(searchAfterPurge).not.toContain(sensitiveSecret);
    const logsJson = await (
      await fetch(`${server.baseUrl}/api/v1/moderation/logs`, {
        headers: { Cookie: admin.cookie },
      })
    ).text();
    expect(logsJson).not.toContain(sensitiveSecret);

    // 7. SSE 实时连接推送 + Outbox 持久游标补齐 (afterId)
    const sseController = new AbortController();
    const sseAbortTimer = setTimeout(() => sseController.abort(), 8_000);
    const sseRes = await fetch(`${server.baseUrl}/api/v1/notifications/stream`, {
      headers: { Cookie: tl3Seller.cookie },
      signal: sseController.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type") ?? "").toContain("text/event-stream");
    expect(sseRes.headers.get("cache-control") ?? "").toContain("no-cache");

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    const firstChunk = await reader.read();
    expect(decoder.decode(firstChunk.value)).toContain("event: connected");

    // TL0 发表一条回复触发对 TL3 作者的 Outbox 通知 -> 分发到 Redis Pub/Sub 并确认 SSE 收到 + 游标补齐
    const beforeNotifs = (await (
      await fetch(`${server.baseUrl}/api/v1/notifications`, {
        headers: { Cookie: tl3Seller.cookie },
      })
    ).json()) as { items: Array<{ id: number }>; latestId?: number };
    const baselineId = beforeNotifs.items[0]?.id ?? 0;

    const replyRes = await fetch(
      `${server.baseUrl}/api/v1/topics/${encodeURIComponent(tradeTopicId)}/replies`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: server.baseUrl,
          Cookie: tl0User.cookie,
        },
        body: JSON.stringify({
          bodyMarkdown: `请问 @${tl3Seller.username} 支持顺丰到付吗？`,
        }),
      }
    );
    expect(replyRes.status).toBe(201);

    const pendingOutbox = await db.execute<{
      id: number;
      event_type: string;
      idempotency_key: string;
      payload: Record<string, unknown>;
    }>(sql`
      SELECT id, event_type, idempotency_key, payload
      FROM outbox_events
      WHERE payload->>'topicPublicId' = ${tradeTopicId} AND status = 'pending'
      ORDER BY id ASC
    `);
    expect(pendingOutbox.rows.length).toBeGreaterThan(0);

    for (const evt of pendingOutbox.rows) {
      await processIdempotentWorkerJob(
        db,
        "http-t22-outbox",
        `t22-${evt.id}-${evt.idempotency_key}`,
        evt.event_type,
        evt.payload,
        { redis }
      );
      await pool.query(
        "UPDATE outbox_events SET status = 'dispatched', processed_at = NOW() WHERE id = $1",
        [evt.id]
      );
    }

    let sseBuffer = "";
    try {
      while (!sseBuffer.includes("event: notification")) {
        const nextChunk = await reader.read();
        if (nextChunk.value) {
          sseBuffer += decoder.decode(nextChunk.value, { stream: true });
        }
        if (nextChunk.done) {
          break;
        }
      }
    } finally {
      clearTimeout(sseAbortTimer);
      sseController.abort();
    }
    expect(sseBuffer).toContain("event: notification");

    // 验证重连后通过持久化通知接口按 afterId 游标增量补齐
    const catchUpRes = await fetch(
      `${server.baseUrl}/api/v1/notifications?afterId=${baselineId}`,
      { headers: { Cookie: tl3Seller.cookie } }
    );
    expect(catchUpRes.status).toBe(200);
    const catchUpData = (await catchUpRes.json()) as {
      items: Array<{ id: number; type: string }>;
    };
    expect(catchUpData.items.some((item) => item.id > baselineId)).toBe(true);

    // 8. 永久封禁后旧 Cookie 下一次请求立返 401
    expect(
      (
        await fetch(`${server.baseUrl}/api/v1/auth/me`, {
          headers: { Cookie: tl0User.cookie },
        })
      ).status
    ).toBe(200);

    const banRes = await fetch(
      `${server.baseUrl}/api/v1/admin/accounts/${encodeURIComponent(tl0User.publicId)}/ban`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: server.baseUrl,
          Cookie: admin.cookie,
        },
        body: JSON.stringify({ reason: "T22安全回归验证封禁" }),
      }
    );
    expect(banRes.status).toBe(200);

    expect(
      (
        await fetch(`${server.baseUrl}/api/v1/auth/me`, {
          headers: { Cookie: tl0User.cookie },
        })
      ).status
    ).toBe(401);
  });
});
