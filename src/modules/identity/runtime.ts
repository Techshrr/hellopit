import { createMailAdapter, createTurnstileAdapter } from "@/shared/adapters";
import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import type { IdentityDeps } from "./service";

export function getIdentityDeps(): IdentityDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    mailAdapter: createMailAdapter(env),
    turnstileAdapter: createTurnstileAdapter(env),
    clock: systemClock,
    appUrl: env.APP_URL,
    sessionTtlDays: env.SESSION_TTL_DAYS,
    emailTokenTtlMinutes: env.EMAIL_TOKEN_TTL_MINUTES,
    passwordResetTtlMinutes: env.PASSWORD_RESET_TTL_MINUTES,
  };
}
