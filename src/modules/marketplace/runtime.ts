import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import type { CollaborationDeps } from "./collaboration-service";
import type { MarketplaceDeps } from "./intent-service";
import type { TransactionDeps } from "./transaction-service";

export function getMarketplaceDeps(): MarketplaceDeps & TransactionDeps & CollaborationDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    clock: systemClock,
    appUrl: env.APP_URL,
    intentExpiryHours: env.TRADE_INTENT_EXPIRY_HOURS,
    intentDeclineCooldownMinutes: env.TRADE_INTENT_DECLINE_COOLDOWN_MINUTES,
    intentDailyLimitPerParty: env.TRADE_INTENT_DAILY_LIMIT_PER_PARTY,
    completionConfirmHours: env.TRADE_COMPLETION_CONFIRM_HOURS,
    progressRateLimitPerHour: env.TRADE_PROGRESS_RATE_LIMIT_PER_HOUR,
    inactivityExpireDays: env.TRADE_INACTIVITY_EXPIRE_DAYS,
  };
}
