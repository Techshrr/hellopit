import { createObjectStorageAdapter } from "@/shared/adapters";
import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import type { MediaDeps } from "./service";

export function getMediaDeps(): MediaDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    objectStorageAdapter: createObjectStorageAdapter(env),
    clock: systemClock,
    maxUploadBytes: env.MEDIA_MAX_UPLOAD_BYTES,
    maxDimension: env.MEDIA_MAX_DIMENSION,
    orphanTtlHours: env.MEDIA_ORPHAN_TTL_HOURS,
  };
}
