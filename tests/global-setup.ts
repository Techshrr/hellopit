import { bootstrapEmailDomainAllowlist } from "../src/modules/identity";
import { createDatabase, createPool } from "../src/shared/db";
import { runMigrationsWithLock } from "../src/shared/db/migrate";
import { createRedisClient } from "../src/shared/redis";
import { assertIsolatedTestEnv } from "./helpers/env-guard";

/**
 * Vitest 全局启动钩子：
 * 仅针对通过 `assertIsolatedTestEnv()` 验证的隔离测试容器库执行迁移并经由正式
 * `bootstrapEmailDomainAllowlist` 写入测试域名（`example.com`, `b.com`），
 * 绝不在生产代码或迁移 SQL 中留存旁路开关。
 */
export async function setup(): Promise<void> {
  const { databaseUrl, redisUrl } = assertIsolatedTestEnv();
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);

  try {
    await runMigrationsWithLock(pool);
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains: ["example.com", "b.com"],
        actorLabel: "vitest-global-setup",
        reason: "Seed isolated test email domains (excluding platform MAIL_FROM hellopit.local)",
        source: "test_setup",
      }
    );
  } finally {
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  }
}
