import { eq } from "drizzle-orm";
import type { Database } from "../db";
import { systemConfigs } from "../db/system-schema";

type DbOrTx = Pick<Database, "select" | "insert">;

export async function getSystemConfig<T>(
  db: Pick<Database, "select">,
  key: string
): Promise<T | null> {
  const rows = await db
    .select({ value: systemConfigs.value })
    .from(systemConfigs)
    .where(eq(systemConfigs.key, key))
    .limit(1);

  if (rows.length === 0) {
    return null;
  }

  return rows[0]!.value as T;
}

export async function upsertSystemConfig<T>(
  db: DbOrTx,
  key: string,
  value: T,
  description = ""
): Promise<void> {
  const now = new Date();
  await db
    .insert(systemConfigs)
    .values({
      key,
      value: value as unknown,
      description,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: systemConfigs.key,
      set: {
        value: value as unknown,
        ...(description ? { description } : {}),
        updatedAt: now,
      },
    });
}
