import { createMailAdapter } from "@/shared/adapters";
import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import { getDefaultMerchantHmacKeyConfig } from "./identity-hmac";
import { createPrivateEvidenceStorageAdapter } from "./evidence-storage";
import type { MerchantDeps } from "./service";
import type { MerchantVerificationDeps } from "./verification-service";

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

export function getMerchantVerificationDeps(): MerchantVerificationDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    clock: systemClock,
    appUrl: env.APP_URL,
    evidenceStorage: createPrivateEvidenceStorageAdapter(env),
    evidenceEncryptionKey: env.MERCHANT_EVIDENCE_ENCRYPTION_KEY,
    verificationValidityDays: env.MERCHANT_VERIFICATION_VALIDITY_DAYS,
    expiringReminderDays: env.MERCHANT_EXPIRING_REMINDER_DAYS,
    evidenceRetentionDays: env.MERCHANT_EVIDENCE_RETENTION_DAYS,
  };
}
