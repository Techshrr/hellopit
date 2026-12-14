import { createMailAdapter } from "@/shared/adapters";
import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import { getDefaultMerchantHmacKeyConfig } from "./identity-hmac";
import type { MerchantDeps } from "./service";

export function getMerchantDeps(): MerchantDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    mailAdapter: createMailAdapter(env),
    clock: systemClock,
    appUrl: env.APP_URL,
    hmacKeyConfig: getDefaultMerchantHmacKeyConfig(),
    maxBusinessPerAccount: env.MERCHANT_MAX_BUSINESS_PER_ACCOUNT,
  };
}
