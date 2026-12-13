import {
  index,
  integer,
  pgTable,
  serial,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

export const mediaAssets = pgTable(
  "media_assets",
  {
    id: serial("id").primaryKey(),
    publicId: varchar("public_id", { length: 12 }).notNull().unique(),
    uploaderAccountId: integer("uploader_account_id").notNull(),
    storageKey: varchar("storage_key", { length: 255 }).notNull().unique(),
    url: varchar("url", { length: 512 }).notNull(),
    contentType: varchar("content_type", { length: 64 }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("unreferenced"),
    referencedByType: varchar("referenced_by_type", { length: 32 }),
    referencedById: integer("referenced_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("media_assets_status_created_idx").on(table.status, table.createdAt),
    index("media_assets_uploader_created_idx").on(
      table.uploaderAccountId,
      table.createdAt
    ),
  ]
);

export type MediaAssetRow = typeof mediaAssets.$inferSelect;
