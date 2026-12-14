import { createMailAdapter } from "@/shared/adapters";
import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import type { PrivacyDeps } from "./privacy-service";

export function getLegalPrivacyDeps(): PrivacyDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    mailAdapter: createMailAdapter(env),
    clock: systemClock,
    appUrl: env.APP_URL,
  };
}
