import { getDb, type Database } from "@/shared/db";
import { getRedis } from "@/shared/redis";
import { systemClock, type Clock } from "@/shared/clock";
import { getEnv } from "@/shared/env";
import type Redis from "ioredis";

export interface UpdaterDeps {
  db: Database;
  redis?: Redis;
  clock?: Clock;
  manifestUrl?: string;
  fetchFn?: typeof fetch;
  extraTrustedKeys?: Readonly<Record<string, string>>;
}

export function getUpdaterDeps(): UpdaterDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    clock: systemClock,
    manifestUrl: env.UPDATE_MANIFEST_URL,
  };
}
