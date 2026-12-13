import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getNodeBySlug,
  getTabBySlug,
  listActiveNodes,
  listActiveTabs,
  seedTaxonomy,
} from "@/modules/taxonomy";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl } = assertIsolatedTestEnv();

describe("T07 Taxonomy 模块与真实 PostgreSQL 集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'test-t07-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'test-t07-%'");
  });

  afterAll(async () => {
    await pool.query("DELETE FROM nodes WHERE slug LIKE 'test-t07-%'");
    await pool.query("DELETE FROM tabs WHERE slug LIKE 'test-t07-%'");
    await pool.end();
  });

  it("应通过幂等种子插入 Tab 与 Node，并支持按 tabSlug 过滤、交易标记查询与缺失返回 null", async () => {
    const firstSeed = await seedTaxonomy(db, {
      tabs: [
        {
          slug: "test-t07-tech",
          name: "测试技术",
          description: "技术讨论测试频道",
          sortOrder: 10,
        },
        {
          slug: "test-t07-trade",
          name: "测试交易",
          description: "轻量交易测试频道",
          sortOrder: 20,
        },
        {
          slug: "test-t07-hidden",
          name: "隐藏频道",
          isActive: false,
          sortOrder: 30,
        },
      ],
      nodes: [
        {
          tabSlug: "test-t07-tech",
          slug: "test-t07-dev",
          name: "研发讨论",
          description: "工程架构与开发",
          isTradeEnabled: false,
          sortOrder: 10,
        },
        {
          tabSlug: "test-t07-trade",
          slug: "test-t07-market",
          name: "二手闲置",
          description: "个人闲置物品转让",
          isTradeEnabled: true,
          sortOrder: 10,
        },
        {
          tabSlug: "test-t07-tech",
          slug: "test-t07-disabled-node",
          name: "停用节点",
          isActive: false,
          sortOrder: 20,
        },
      ],
    });

    expect(firstSeed.insertedTabs).toBe(3);
    expect(firstSeed.insertedNodes).toBe(3);

    // 重复执行必须幂等，不报错且不重复插入
    const secondSeed = await seedTaxonomy(db, {
      tabs: [{ slug: "test-t07-tech", name: "测试技术" }],
      nodes: [{ tabSlug: "test-t07-tech", slug: "test-t07-dev", name: "研发讨论" }],
    });
    expect(secondSeed.insertedTabs).toBe(0);
    expect(secondSeed.insertedNodes).toBe(0);

    const activeTabs = await listActiveTabs(db);
    const activeTabSlugs = activeTabs.map((t) => t.slug);
    expect(activeTabSlugs).toContain("test-t07-tech");
    expect(activeTabSlugs).toContain("test-t07-trade");
    expect(activeTabSlugs).not.toContain("test-t07-hidden");

    const techTab = await getTabBySlug(db, "test-t07-tech");
    expect(techTab?.name).toBe("测试技术");
    expect(await getTabBySlug(db, "test-t07-hidden")).toBeNull();
    expect(await getTabBySlug(db, "test-t07-missing")).toBeNull();

    const filteredNodes = await listActiveNodes(db, { tabSlug: "test-t07-tech" });
    expect(filteredNodes.map((n) => n.slug)).toEqual(["test-t07-dev"]);

    const marketNode = await getNodeBySlug(db, "test-t07-market");
    expect(marketNode).not.toBeNull();
    expect(marketNode?.isTradeEnabled).toBe(true);
    expect(marketNode?.tabSlug).toBe("test-t07-trade");

    expect(await getNodeBySlug(db, "test-t07-disabled-node")).toBeNull();
    expect(await getNodeBySlug(db, "test-t07-missing-node")).toBeNull();
  });
});
