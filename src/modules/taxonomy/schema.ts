import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const tabs = pgTable(
  "tabs",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("tabs_sort_order_idx").on(table.sortOrder, table.id)]
);

export const nodes = pgTable(
  "nodes",
  {
    id: serial("id").primaryKey(),
    tabId: integer("tab_id")
      .notNull()
      .references(() => tabs.id, { onDelete: "restrict" }),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    isTradeEnabled: boolean("is_trade_enabled").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("nodes_tab_id_idx").on(table.tabId),
    index("nodes_sort_order_idx").on(table.sortOrder, table.id),
  ]
);

export type TabRow = typeof tabs.$inferSelect;
export type NodeRow = typeof nodes.$inferSelect;
