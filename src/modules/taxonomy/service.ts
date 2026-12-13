import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "@/shared/db";
import { nodes, tabs } from "./schema";

export interface PublicTab {
  id: number;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface PublicNode {
  id: number;
  tabId: number;
  tabSlug: string;
  tabName: string;
  slug: string;
  name: string;
  description: string;
  isTradeEnabled: boolean;
  sortOrder: number;
}

export interface SeedTabInput {
  slug: string;
  name: string;
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface SeedNodeInput {
  tabSlug: string;
  slug: string;
  name: string;
  description?: string;
  isTradeEnabled?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}

export interface SeedTaxonomyInput {
  tabs: SeedTabInput[];
  nodes: SeedNodeInput[];
}

export async function listActiveTabs(db: Database): Promise<PublicTab[]> {
  return db
    .select({
      id: tabs.id,
      slug: tabs.slug,
      name: tabs.name,
      description: tabs.description,
      sortOrder: tabs.sortOrder,
    })
    .from(tabs)
    .where(eq(tabs.isActive, true))
    .orderBy(asc(tabs.sortOrder), asc(tabs.id));
}

export async function getTabBySlug(db: Database, slug: string): Promise<PublicTab | null> {
  const rows = await db
    .select({
      id: tabs.id,
      slug: tabs.slug,
      name: tabs.name,
      description: tabs.description,
      sortOrder: tabs.sortOrder,
    })
    .from(tabs)
    .where(and(eq(tabs.slug, slug), eq(tabs.isActive, true)))
    .limit(1);

  return rows[0] ?? null;
}

export async function listActiveNodes(
  db: Database,
  options: { tabSlug?: string } = {}
): Promise<PublicNode[]> {
  const conditions = [eq(nodes.isActive, true), eq(tabs.isActive, true)];
  if (options.tabSlug) {
    conditions.push(eq(tabs.slug, options.tabSlug));
  }

  return db
    .select({
      id: nodes.id,
      tabId: nodes.tabId,
      tabSlug: tabs.slug,
      tabName: tabs.name,
      slug: nodes.slug,
      name: nodes.name,
      description: nodes.description,
      isTradeEnabled: nodes.isTradeEnabled,
      sortOrder: nodes.sortOrder,
    })
    .from(nodes)
    .innerJoin(tabs, eq(nodes.tabId, tabs.id))
    .where(and(...conditions))
    .orderBy(asc(nodes.sortOrder), asc(nodes.id));
}

export async function getNodeBySlug(db: Database, slug: string): Promise<PublicNode | null> {
  const rows = await db
    .select({
      id: nodes.id,
      tabId: nodes.tabId,
      tabSlug: tabs.slug,
      tabName: tabs.name,
      slug: nodes.slug,
      name: nodes.name,
      description: nodes.description,
      isTradeEnabled: nodes.isTradeEnabled,
      sortOrder: nodes.sortOrder,
    })
    .from(nodes)
    .innerJoin(tabs, eq(nodes.tabId, tabs.id))
    .where(and(eq(nodes.slug, slug), eq(nodes.isActive, true), eq(tabs.isActive, true)))
    .limit(1);

  return rows[0] ?? null;
}

export async function listNodesByIds(
  db: Database,
  nodeIds: number[]
): Promise<PublicNode[]> {
  const uniqueIds = Array.from(new Set(nodeIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) {
    return [];
  }

  return db
    .select({
      id: nodes.id,
      tabId: nodes.tabId,
      tabSlug: tabs.slug,
      tabName: tabs.name,
      slug: nodes.slug,
      name: nodes.name,
      description: nodes.description,
      isTradeEnabled: nodes.isTradeEnabled,
      sortOrder: nodes.sortOrder,
    })
    .from(nodes)
    .innerJoin(tabs, eq(nodes.tabId, tabs.id))
    .where(inArray(nodes.id, uniqueIds));
}

// 可配置幂等种子注入：不硬编码未批准的正式清单，由外部配置或测试数据传入
export async function seedTaxonomy(
  db: Database,
  input: SeedTaxonomyInput
): Promise<{ insertedTabs: number; insertedNodes: number }> {
  return db.transaction(async (tx) => {
    let insertedTabs = 0;
    let insertedNodes = 0;

    for (const tab of input.tabs) {
      const res = await tx
        .insert(tabs)
        .values({
          slug: tab.slug,
          name: tab.name,
          description: tab.description ?? "",
          sortOrder: tab.sortOrder ?? 0,
          isActive: tab.isActive ?? true,
        })
        .onConflictDoNothing({ target: tabs.slug })
        .returning({ id: tabs.id });
      insertedTabs += res.length;
    }

    const allTabs = await tx.select({ id: tabs.id, slug: tabs.slug }).from(tabs);
    const tabIdBySlug = new Map(allTabs.map((t) => [t.slug, t.id]));

    for (const node of input.nodes) {
      const tabId = tabIdBySlug.get(node.tabSlug);
      if (!tabId) {
        throw new Error(`Unknown tabSlug "${node.tabSlug}" when seeding node "${node.slug}"`);
      }

      const res = await tx
        .insert(nodes)
        .values({
          tabId,
          slug: node.slug,
          name: node.name,
          description: node.description ?? "",
          isTradeEnabled: node.isTradeEnabled ?? false,
          sortOrder: node.sortOrder ?? 0,
          isActive: node.isActive ?? true,
        })
        .onConflictDoNothing({ target: nodes.slug })
        .returning({ id: nodes.id });
      insertedNodes += res.length;
    }

    return { insertedTabs, insertedNodes };
  });
}
