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

export interface AdminTabRecord extends PublicTab {
  isActive: boolean;
}

export interface AdminNodeRecord extends PublicNode {
  isActive: boolean;
}

export class TaxonomyError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "TaxonomyError";
  }
}

const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,39}$/;

function assertValidSlug(slug: string, kind: "Tab" | "Node"): string {
  const normalized = slug.trim().toLowerCase();
  if (!SLUG_REGEX.test(normalized)) {
    throw new TaxonomyError(
      "INVALID_SLUG",
      400,
      `${kind} slug 须为 1–40 位小写字母、数字或连字符`
    );
  }
  return normalized;
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code =
    (error as { code?: string; cause?: { code?: string } }).code ??
    (error as { cause?: { code?: string } }).cause?.code;
  return code === "23505";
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

export async function listAllTabsForAdmin(db: Database): Promise<AdminTabRecord[]> {
  return db
    .select({
      id: tabs.id,
      slug: tabs.slug,
      name: tabs.name,
      description: tabs.description,
      sortOrder: tabs.sortOrder,
      isActive: tabs.isActive,
    })
    .from(tabs)
    .orderBy(asc(tabs.sortOrder), asc(tabs.id));
}

export async function listAllNodesForAdmin(db: Database): Promise<AdminNodeRecord[]> {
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
      isActive: nodes.isActive,
    })
    .from(nodes)
    .innerJoin(tabs, eq(nodes.tabId, tabs.id))
    .orderBy(asc(nodes.sortOrder), asc(nodes.id));
}

export async function createTab(
  db: Database,
  input: SeedTabInput
): Promise<AdminTabRecord> {
  const slug = assertValidSlug(input.slug, "Tab");
  const name = input.name.trim();
  if (!name || name.length > 40) {
    throw new TaxonomyError("INVALID_NAME", 400, "Tab 名称须为 1–40 个字符");
  }

  try {
    const inserted = await db
      .insert(tabs)
      .values({
        slug,
        name,
        description: (input.description ?? "").trim(),
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning({
        id: tabs.id,
        slug: tabs.slug,
        name: tabs.name,
        description: tabs.description,
        sortOrder: tabs.sortOrder,
        isActive: tabs.isActive,
      });

    return inserted[0]!;
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new TaxonomyError("TAB_SLUG_EXISTS", 409, `Tab "${slug}" 已存在`);
    }
    throw error;
  }
}

export async function updateTab(
  db: Database,
  slugInput: string,
  input: {
    name?: string;
    description?: string;
    sortOrder?: number;
    isActive?: boolean;
  }
): Promise<AdminTabRecord> {
  const slug = slugInput.trim().toLowerCase();
  const patch: Partial<typeof tabs.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name || name.length > 40) {
      throw new TaxonomyError("INVALID_NAME", 400, "Tab 名称须为 1–40 个字符");
    }
    patch.name = name;
  }
  if (input.description !== undefined) {
    patch.description = input.description.trim();
  }
  if (input.sortOrder !== undefined) {
    patch.sortOrder = input.sortOrder;
  }
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive;
  }

  const updated = await db
    .update(tabs)
    .set(patch)
    .where(eq(tabs.slug, slug))
    .returning({
      id: tabs.id,
      slug: tabs.slug,
      name: tabs.name,
      description: tabs.description,
      sortOrder: tabs.sortOrder,
      isActive: tabs.isActive,
    });

  const row = updated[0];
  if (!row) {
    throw new TaxonomyError("TAB_NOT_FOUND", 404, `Tab "${slug}" 不存在`);
  }
  return row;
}

export async function createNode(
  db: Database,
  input: SeedNodeInput
): Promise<AdminNodeRecord> {
  const slug = assertValidSlug(input.slug, "Node");
  const tabSlug = input.tabSlug.trim().toLowerCase();
  const name = input.name.trim();
  if (!name || name.length > 50) {
    throw new TaxonomyError("INVALID_NAME", 400, "Node 名称须为 1–50 个字符");
  }

  const parentTabs = await db
    .select({ id: tabs.id, slug: tabs.slug, name: tabs.name })
    .from(tabs)
    .where(eq(tabs.slug, tabSlug))
    .limit(1);

  const parentTab = parentTabs[0];
  if (!parentTab) {
    throw new TaxonomyError("TAB_NOT_FOUND", 404, `所属 Tab "${tabSlug}" 不存在`);
  }

  try {
    const inserted = await db
      .insert(nodes)
      .values({
        tabId: parentTab.id,
        slug,
        name,
        description: (input.description ?? "").trim(),
        isTradeEnabled: input.isTradeEnabled ?? false,
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning({
        id: nodes.id,
        tabId: nodes.tabId,
        slug: nodes.slug,
        name: nodes.name,
        description: nodes.description,
        isTradeEnabled: nodes.isTradeEnabled,
        sortOrder: nodes.sortOrder,
        isActive: nodes.isActive,
      });

    const row = inserted[0]!;
    return {
      ...row,
      tabSlug: parentTab.slug,
      tabName: parentTab.name,
    };
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new TaxonomyError("NODE_SLUG_EXISTS", 409, `Node "${slug}" 已存在`);
    }
    throw error;
  }
}

export async function updateNode(
  db: Database,
  slugInput: string,
  input: {
    tabSlug?: string;
    name?: string;
    description?: string;
    isTradeEnabled?: boolean;
    sortOrder?: number;
    isActive?: boolean;
  }
): Promise<AdminNodeRecord> {
  const slug = slugInput.trim().toLowerCase();
  const patch: Partial<typeof nodes.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.tabSlug !== undefined) {
    const nextTabSlug = input.tabSlug.trim().toLowerCase();
    const targetTabs = await db
      .select({ id: tabs.id })
      .from(tabs)
      .where(eq(tabs.slug, nextTabSlug))
      .limit(1);
    if (!targetTabs[0]) {
      throw new TaxonomyError("TAB_NOT_FOUND", 404, `所属 Tab "${nextTabSlug}" 不存在`);
    }
    patch.tabId = targetTabs[0].id;
  }

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name || name.length > 50) {
      throw new TaxonomyError("INVALID_NAME", 400, "Node 名称须为 1–50 个字符");
    }
    patch.name = name;
  }
  if (input.description !== undefined) {
    patch.description = input.description.trim();
  }
  if (input.isTradeEnabled !== undefined) {
    patch.isTradeEnabled = input.isTradeEnabled;
  }
  if (input.sortOrder !== undefined) {
    patch.sortOrder = input.sortOrder;
  }
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive;
  }

  const updated = await db
    .update(nodes)
    .set(patch)
    .where(eq(nodes.slug, slug))
    .returning({
      id: nodes.id,
      tabId: nodes.tabId,
      slug: nodes.slug,
      name: nodes.name,
      description: nodes.description,
      isTradeEnabled: nodes.isTradeEnabled,
      sortOrder: nodes.sortOrder,
      isActive: nodes.isActive,
    });

  const row = updated[0];
  if (!row) {
    throw new TaxonomyError("NODE_NOT_FOUND", 404, `Node "${slug}" 不存在`);
  }

  const parentTabs = await db
    .select({ slug: tabs.slug, name: tabs.name })
    .from(tabs)
    .where(eq(tabs.id, row.tabId))
    .limit(1);

  return {
    ...row,
    tabSlug: parentTabs[0]!.slug,
    tabName: parentTabs[0]!.name,
  };
}
