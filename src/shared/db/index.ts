import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "../env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

export function createPool(connectionString: string = getEnv().DATABASE_URL): Pool {
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export function createDatabase(pool: Pool): Database {
  return drizzle(pool, { schema });
}

let sharedPool: Pool | null = null;
let sharedDb: Database | null = null;

export function getSharedPool(): Pool {
  if (!sharedPool) {
    sharedPool = createPool();
  }
  return sharedPool;
}

export function getDb(): Database {
  if (!sharedDb) {
    sharedDb = createDatabase(getSharedPool());
  }
  return sharedDb;
}

export async function checkDatabaseHealth(pool: Pool = getSharedPool()): Promise<boolean> {
  try {
    const res = await pool.query<{ ok: number }>("SELECT 1 AS ok");
    return res.rows[0]?.ok === 1;
  } catch {
    return false;
  }
}

export async function closeSharedDatabase(): Promise<void> {
  if (sharedPool) {
    const pool = sharedPool;
    sharedPool = null;
    sharedDb = null;
    await pool.end();
  }
}
