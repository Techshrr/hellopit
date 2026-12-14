import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isEmailAllowlistConfigured } from "@/modules/identity";
import { systemClock } from "@/shared/clock";
import { zhCN } from "@/shared/copy/zh-CN";
import { checkDatabaseHealth, getDb } from "@/shared/db";
import { areProductionSecretsHardened, getEnv } from "@/shared/env";
import { createLogger } from "@/shared/logger";
import { checkRedisHealth } from "@/shared/redis";
import { getAppVersion } from "@/shared/version";

export const dynamic = "force-dynamic";

const logger = createLogger("api-health");

export async function GET(request: Request) {
  const requestId = request.headers.get("x-request-id") ?? randomUUID();
  const env = getEnv();
  const secretsHardened = areProductionSecretsHardened(env);
  const [pgHealthy, redisHealthy] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(),
  ]);

  const allowlistConfigured = pgHealthy
    ? await isEmailAllowlistConfigured(getDb()).catch(() => false)
    : false;

  const healthy = pgHealthy && redisHealthy;
  const status = healthy ? 200 : 503;

  logger.info("Health check executed", {
    requestId,
    postgres: pgHealthy ? "ok" : "error",
    redis: redisHealthy ? "ok" : "error",
    allowlistConfigured,
    secretsHardened,
    httpStatus: status,
  });

  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      version: getAppVersion(),
      message: healthy ? zhCN.health.ok : zhCN.health.degraded,
      checks: {
        postgres: pgHealthy ? "ok" : "error",
        redis: redisHealthy ? "ok" : "error",
        emailAllowlist: allowlistConfigured ? "configured" : "empty_default_deny",
        secrets: secretsHardened ? "hardened" : "dev_default_warning",
      },
      allowlistConfigured,
      secretsHardened,
      timestamp: systemClock.now().toISOString(),
    },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Request-Id": requestId,
      },
    }
  );
}
