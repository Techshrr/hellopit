import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedTaxonomy } from "@/modules/taxonomy";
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

describe("T09 真实 Next.js HTTP Topic 发布、T08 图片上传联调、SSR 与 SEO 测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  let server: RunningNextServer;

  async function cleanup() {
    await pool.query("DELETE FROM topics WHERE title LIKE '[HTTP_T09]%'");
    await pool.query(
      "DELETE FROM media_assets WHERE uploader_account_id IN (SELECT id FROM accounts WHERE username_lower LIKE 'http_t09_%')"
    );
    await pool.query("DELETE FROM accounts WHERE username_lower LIKE 'http_t09_%'");
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t09-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t09-%'");
    const keys = [
      ...(await redis.keys("*10.91.*")),
      ...(await redis.keys("*http_t09_*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await cleanup();

    await seedTaxonomy(db, {
      tabs: [{ slug: "http-t09-tab", name: "T09频道", sortOrder: 1 }],
      nodes: [
        {
          tabSlug: "http-t09-tab",
          slug: "http-t09-node",
          name: "T09综合节点",
          sortOrder: 1,
        },
      ],
    });

    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        MEDIA_PUBLIC_BASE_URL: "https://cdn-t09.hellopit.invalid",
      },
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("应完成图片上传 + 发布 Topic 联调、净化 XSS、输出 SSR/OG/Sitemap/Robots 与三排序", async () => {
    // 1. 注册并验证登录
    const regRes = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        "x-real-ip": "10.91.0.1",
      },
      body: JSON.stringify({
        email: "http_t09_u1@example.com",
        username: "http_t09_u1",
        password: "Password123!",
        turnstileToken: "local-pass",
        acceptTermsOfService: true,
        acceptPrivacyPolicy: true,
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = extractSessionCookie(regRes.headers.get("set-cookie"));
    const regJson = (await regRes.json()) as { user: { publicId: string } };

    // 未验证账户发帖被 403 EMAIL_NOT_VERIFIED 拒绝
    const unverifiedPost = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t09-node",
        title: "[HTTP_T09] 未验证不可发帖",
        bodyMarkdown: "正文",
      }),
    });
    expect(unverifiedPost.status).toBe(403);

    await pool.query(
      "UPDATE accounts SET email_verified_at = NOW(), trust_level = 1 WHERE public_id = $1",
      [regJson.user.publicId]
    );

    // 2. 通过 T08 接口上传真实图片
    const pngBuf = await sharp({
      create: { width: 18, height: 18, channels: 3, background: { r: 30, g: 90, b: 220 } },
    })
      .png()
      .toBuffer();

    const uploadForm = new FormData();
    uploadForm.append("file", new Blob([new Uint8Array(pngBuf)], { type: "image/png" }), "shot.png");
    const uploadRes = await fetch(`${server.baseUrl}/api/v1/media/images`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: cookie, "x-real-ip": "10.91.0.2" },
      body: uploadForm,
    });
    expect(uploadRes.status).toBe(201);
    const uploadJson = (await uploadRes.json()) as {
      asset: { publicId: string; url: string };
    };

    // 3. 发布包含上传图片、外链与恶意 XSS 试探的 Topic
    const createRes = await fetch(`${server.baseUrl}/api/v1/topics`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({
        nodeSlug: "http-t09-node",
        title: "[HTTP_T09] 完整联调话题",
        bodyMarkdown: [
          '正文开始 <script>alert("boom")</script>',
          `![截图](${uploadJson.asset.url})`,
          "[官方文档](https://nextjs.org/docs)",
        ].join("\n\n"),
        mediaAssetPublicIds: [uploadJson.asset.publicId],
      }),
    });
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      topic: { publicId: string; bodyHtml: string };
    };
    const topicId = createJson.topic.publicId;

    // 检查 Media 资产已被引用标记
    const mediaStatus = await pool.query<{ status: string }>(
      "SELECT status FROM media_assets WHERE public_id = $1",
      [uploadJson.asset.publicId]
    );
    expect(mediaStatus.rows[0]?.status).toBe("referenced");

    // 4. SSR 详情页校验（Safe HTML + OpenGraph + Canonical）
    const detailRes = await fetch(`${server.baseUrl}/t/${topicId}`);
    expect(detailRes.status).toBe(200);
    const detailHtml = await detailRes.text();
    expect(detailHtml).toContain("[HTTP_T09] 完整联调话题");
    expect(detailHtml).toContain(uploadJson.asset.url);
    expect(detailHtml).not.toContain("<script>alert");
    expect(detailHtml).toContain('rel="noopener noreferrer ugc nofollow"');
    expect(detailHtml).toContain(`href="${server.baseUrl}/t/${topicId}"`);
    expect(detailHtml).toContain('property="og:type" content="article"');

    // 5. 首页与 Node 列表三排序正常响应
    for (const urlPath of [
      "/?sort=active",
      "/?sort=latest",
      "/?sort=hot",
      "/n/http-t09-node?sort=hot",
    ]) {
      const listRes = await fetch(`${server.baseUrl}${urlPath}`);
      expect(listRes.status).toBe(200);
      expect(await listRes.text()).toContain("[HTTP_T09] 完整联调话题");
    }

    // 6. /sitemap.xml 与 /robots.txt 验收
    const sitemapRes = await fetch(`${server.baseUrl}/sitemap.xml`);
    expect(sitemapRes.status).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain(`${server.baseUrl}/n/http-t09-node`);
    expect(sitemapXml).toContain(`${server.baseUrl}/t/${topicId}`);

    const robotsRes = await fetch(`${server.baseUrl}/robots.txt`);
    expect(robotsRes.status).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain("Disallow: /api/");
    expect(robotsTxt).toContain(`Sitemap: ${server.baseUrl}/sitemap.xml`);
  });
});
