import { desc, eq, sql } from "drizzle-orm";
import type { Database } from "../db";
import { systemClock, type Clock } from "../clock";
import { createLogger } from "../logger";
import { outboxEvents, processedJobs, type OutboxEventRow } from "./schema";

const logger = createLogger("outbox");

export type DbOrTx = Pick<Database, "insert" | "select" | "update" | "execute">;

export interface EnqueueOutboxInput {
  eventType: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  maxAttempts?: number;
  clock?: Clock;
}

export async function enqueueOutboxEvent(
  db: DbOrTx,
  input: EnqueueOutboxInput
): Promise<{ inserted: boolean; eventId: number | null }> {
  const now = (input.clock ?? systemClock).now();
  const rows = await db
    .insert(outboxEvents)
    .values({
      eventType: input.eventType,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload,
      status: "pending",
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 5,
      nextAttemptAt: now,
      createdAt: now,
    })
    .onConflictDoNothing({ target: outboxEvents.idempotencyKey })
    .returning({ id: outboxEvents.id });

  const inserted = rows.length > 0;
  return { inserted, eventId: rows[0]?.id ?? null };
}

export async function runWithJobIdempotency<T>(
  db: Database,
  jobKey: string,
  queueName: string,
  handler: (tx: DbOrTx) => Promise<T>,
  clock: Clock = systemClock
): Promise<{ executed: true; result: T } | { executed: false; deduplicated: true }> {
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(processedJobs)
      .values({
        jobKey,
        queueName,
        processedAt: clock.now(),
      })
      .onConflictDoNothing({ target: processedJobs.jobKey })
      .returning({ jobKey: processedJobs.jobKey });

    if (inserted.length === 0) {
      return { executed: false, deduplicated: true };
    }

    const result = await handler(tx);
    return { executed: true, result };
  });
}

export interface DispatchSummary {
  claimed: number;
  dispatched: number;
  retried: number;
  deadLettered: number;
}

export async function dispatchPendingOutboxEvents(
  db: Database,
  dispatcher: (event: OutboxEventRow) => Promise<void>,
  options: {
    batchSize?: number;
    baseBackoffMs?: number;
    clock?: Clock;
  } = {}
): Promise<DispatchSummary> {
  const batchSize = options.batchSize ?? 20;
  const baseBackoffMs = options.baseBackoffMs ?? 1000;
  const clock = options.clock ?? systemClock;
  const now = clock.now();

  return db.transaction(async (tx) => {
    const claimedResult = await tx.execute<{
      id: number;
      event_type: string;
      idempotency_key: string;
      payload: Record<string, unknown>;
      status: "pending" | "dispatched" | "dead_letter";
      attempts: number;
      max_attempts: number;
      next_attempt_at: Date;
      last_error: string | null;
      created_at: Date;
      processed_at: Date | null;
    }>(sql`
      SELECT id, event_type, idempotency_key, payload, status, attempts, max_attempts, next_attempt_at, last_error, created_at, processed_at
      FROM outbox_events
      WHERE status = 'pending' AND next_attempt_at <= ${now}
      ORDER BY id ASC
      LIMIT ${Math.max(1, Math.min(200, Math.floor(batchSize)))}
      FOR UPDATE SKIP LOCKED
    `);

    const rows = claimedResult.rows;
    const summary: DispatchSummary = {
      claimed: rows.length,
      dispatched: 0,
      retried: 0,
      deadLettered: 0,
    };

    for (const raw of rows) {
      const event: OutboxEventRow = {
        id: raw.id,
        eventType: raw.event_type,
        idempotencyKey: raw.idempotency_key,
        payload: raw.payload,
        status: raw.status,
        attempts: raw.attempts,
        maxAttempts: raw.max_attempts,
        nextAttemptAt: new Date(raw.next_attempt_at),
        lastError: raw.last_error,
        createdAt: new Date(raw.created_at),
        processedAt: raw.processed_at ? new Date(raw.processed_at) : null,
      };

      try {
        await dispatcher(event);
        await tx
          .update(outboxEvents)
          .set({
            status: "dispatched",
            attempts: event.attempts + 1,
            lastError: null,
            processedAt: clock.now(),
          })
          .where(eq(outboxEvents.id, event.id));
        summary.dispatched += 1;
      } catch (error) {
        const nextAttempts = event.attempts + 1;
        const message = error instanceof Error ? error.message : String(error);
        const isDead = nextAttempts >= event.maxAttempts;

        if (isDead) {
          await tx
            .update(outboxEvents)
            .set({
              status: "dead_letter",
              attempts: nextAttempts,
              lastError: message,
            })
            .where(eq(outboxEvents.id, event.id));
          summary.deadLettered += 1;
          logger.error("Outbox event moved to dead_letter", {
            eventId: event.id,
            eventType: event.eventType,
            idempotencyKey: event.idempotencyKey,
            attempts: nextAttempts,
            error: message,
          });
        } else {
          const delayMs = baseBackoffMs * 2 ** (nextAttempts - 1);
          const nextAttemptAt = new Date(clock.nowMs() + delayMs);
          await tx
            .update(outboxEvents)
            .set({
              status: "pending",
              attempts: nextAttempts,
              lastError: message,
              nextAttemptAt,
            })
            .where(eq(outboxEvents.id, event.id));
          summary.retried += 1;
          logger.warn("Outbox event dispatch failed, scheduled retry", {
            eventId: event.id,
            eventType: event.eventType,
            attempts: nextAttempts,
            nextAttemptAt: nextAttemptAt.toISOString(),
            error: message,
          });
        }
      }
    }

    return summary;
  });
}

export async function listDeadLetterOutboxEvents(
  db: Database,
  limit: number = 50
): Promise<OutboxEventRow[]> {
  return db
    .select()
    .from(outboxEvents)
    .where(eq(outboxEvents.status, "dead_letter"))
    .orderBy(desc(outboxEvents.id))
    .limit(limit);
}

/**
 * 供法定/隐私物理清除脱敏 Outbox 历史或待发载荷中关联目标的敏感正文，绝不留存原文。
 */
export async function redactOutboxPayloadsForTarget(
  db: Pick<Database, "update">,
  targetPublicId: string
): Promise<number> {
  const updated = await db
    .update(outboxEvents)
    .set({
      payload: { redacted: true, targetPublicId },
    })
    .where(
      sql`${outboxEvents.payload}->>'topicPublicId' = ${targetPublicId} OR ${outboxEvents.payload}->>'replyPublicId' = ${targetPublicId} OR ${outboxEvents.payload}->>'targetPublicId' = ${targetPublicId}`
    )
    .returning({ id: outboxEvents.id });

  return updated.length;
}

export * from "./schema";
