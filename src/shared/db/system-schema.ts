import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const systemConfigs = pgTable("system_configs", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  description: text("description").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SystemConfigRow = typeof systemConfigs.$inferSelect;
