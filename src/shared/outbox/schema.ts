import { integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const OUTBOX_STATUSES = ["pending", "dispatched", "dead_letter"] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const outboxEvents = pgTable("outbox_events", {
  id: serial("id").primaryKey(),
  eventType: text("event_type").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: text("status").$type<OutboxStatus>().notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
});

export const processedJobs = pgTable("processed_jobs", {
  jobKey: text("job_key").primaryKey(),
  queueName: text("queue_name").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});

export type OutboxEventRow = typeof outboxEvents.$inferSelect;
