import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedTaxonomy } from "@/modules/taxonomy";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

describe("T07 SSR 导航、Node 路由与 Taxonomy API 真实 HTTP 测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  let server: RunningNextServer;

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t07-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t07-%'");

    await seedTaxonomy(db, {
      tabs: [
        {
          slug: "http-t07-tech",
          name: "技术频道",
          description: "工程技术交流",
          sortOrder: 1,
        },
        {
          slug: "http-t07-trade",
          name: "交易频道",
          description: "轻量交易集市",
          sortOrder: 2,
        },
      ],
      nodes: [
        {
          tabSlug: "http-t07-tech",
          slug: "http-t07-go",
          name: "Go 语言",
          description: "并发与服务端实践",
          isTradeEnabled: false,
          sortOrder: 1,
        },
        {
          tabSlug: "http-t07-trade",
          slug: "http-t07-deals",
          name: "优惠信息",
          description: "服务器与硬件优惠",
          isTradeEnabled: true,
          sortOrder: 1,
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
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'http-t07-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'http-t07-%'");
    await pool.end();
  });

  it("GET / 与 GET /?tab=<slug> 应返回正确 SSR HTML、canonical 链接和简体中文两栏布局", async () => {
    const homeRes = await fetch(`${server.baseUrl}/`);
    expect(homeRes.status).toBe(200);
    const homeHtml = await homeRes.text();
    expect(homeHtml).toContain('lang="zh-CN"');
    expect(homeHtml).toContain("技术频道");
    expect(homeHtml).toContain("交易频道");
    expect(homeHtml).toContain("Go 语言");
    expect(homeHtml).toContain(`href="${server.baseUrl}/"`);

    const tabRes = await fetch(`${server.baseUrl}/?tab=http-t07-trade`);
    expect(tabRes.status).toBe(200);
    const tabHtml = await tabRes.text();
    expect(tabHtml).toContain("交易频道");
    expect(tabHtml).toContain("优惠信息");
    expect(tabHtml).toContain("交易节点");
    expect(tabHtml).toContain(`href="${server.baseUrl}/?tab=http-t07-trade"`);
  });

  it("GET /n/<slug> 应正确渲染节点页并在不存在时返回 404", async () => {
    const nodeRes = await fetch(`${server.baseUrl}/n/http-t07-deals`);
    expect(nodeRes.status).toBe(200);
    const nodeHtml = await nodeRes.text();
    expect(nodeHtml).toContain("优惠信息");
    expect(nodeHtml).toContain("交易节点");
    expect(nodeHtml).toContain(`href="${server.baseUrl}/n/http-t07-deals"`);

    const notFoundRes = await fetch(`${server.baseUrl}/n/http-t07-does-not-exist`);
    expect(notFoundRes.status).toBe(404);
  });

  it("GET /api/v1/taxonomy 应返回 Tab 与过滤后的 Node JSON 数据", async () => {
    const apiRes = await fetch(`${server.baseUrl}/api/v1/taxonomy?tab=http-t07-tech`);
    expect(apiRes.status).toBe(200);
    const data = (await apiRes.json()) as {
      tabs: Array<{ slug: string }>;
      nodes: Array<{ slug: string; tabSlug: string }>;
    };
    expect(data.tabs.some((t) => t.slug === "http-t07-tech")).toBe(true);
    expect(data.nodes.map((n) => n.slug)).toEqual(["http-t07-go"]);
  });
});
