import path from "node:path";
import { ESLint } from "eslint";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDatabaseHealth, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { generatePublicId, withPublicIdCollisionRetry } from "@/shared/public-id";
import { checkRedisHealth, createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

describe("T01 真实 PostgreSQL / Redis / 静态边界集成测试", () => {
  const pool = createPool(databaseUrl);
  const redis = createRedisClient(redisUrl);

  beforeAll(async () => {
    const [pgOk, redisOk] = await Promise.all([
      checkDatabaseHealth(pool),
      checkRedisHealth(redis),
    ]);
    expect(pgOk).toBe(true);
    expect(redisOk).toBe(true);
  });

  afterAll(async () => {
    await pool.query("DROP TABLE IF EXISTS tmp_t01_public_id_test");
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("并发执行 Migration 应通过 PostgreSQL Advisory Lock 串行保护并成功创建表", async () => {
    const p1 = createPool(databaseUrl);
    const p2 = createPool(databaseUrl);
    const p3 = createPool(databaseUrl);
    try {
      await Promise.all([
        runMigrationsWithLock(p1),
        runMigrationsWithLock(p2),
        runMigrationsWithLock(p3),
      ]);
    } finally {
      await Promise.all([p1.end(), p2.end(), p3.end()]);
    }

    const res = await pool.query<{ exists: string | null }>(
      "SELECT to_regclass('public.system_configs') AS exists"
    );
    expect(res.rows[0]?.exists).toBe("system_configs");
  });

  it("真实 PostgreSQL 唯一约束冲突时应触发公开 ID 碰撞重试并成功落库", async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tmp_t01_public_id_test (
        id serial PRIMARY KEY,
        public_id varchar(12) NOT NULL UNIQUE
      )
    `);
    await pool.query("TRUNCATE TABLE tmp_t01_public_id_test");

    const collidingId = "collide00001";
    await pool.query("INSERT INTO tmp_t01_public_id_test (public_id) VALUES ($1)", [
      collidingId,
    ]);

    const candidates = [collidingId, generatePublicId()];
    let cursor = 0;

    const insertedId = await withPublicIdCollisionRetry(
      async (publicId) => {
        const res = await pool.query<{ public_id: string }>(
          "INSERT INTO tmp_t01_public_id_test (public_id) VALUES ($1) RETURNING public_id",
          [publicId]
        );
        return res.rows[0]!.public_id;
      },
      {
        maxAttempts: 5,
        idGenerator: () => candidates[cursor++] ?? generatePublicId(),
      }
    );

    expect(insertedId).not.toBe(collidingId);
    expect(cursor).toBe(2);
  });

  it("真实 Redis 应能正常读写隔离测试键", async () => {
    const key = "hellopit:test:t01:ping";
    await redis.set(key, "pong", "EX", 30);
    const val = await redis.get(key);
    await redis.del(key);
    expect(val).toBe("pong");
  });

  it("CI ESLint 静态守卫应拦截跨模块访问内部 Schema 並放行公开入口导入", async () => {
    const eslint = new ESLint({
      cwd: process.cwd(),
      overrideConfigFile: path.resolve(process.cwd(), "eslint.config.mjs"),
    });

    const illegalInternal = await eslint.lintText(
      `import "@/modules/identity/schema";\nexport const x = 1;\n`,
      { filePath: path.resolve(process.cwd(), "src/modules/discussion/__probe_illegal__.ts") }
    );
    expect(illegalInternal[0]?.errorCount).toBeGreaterThan(0);
    expect(
      illegalInternal[0]?.messages.some((m) => m.ruleId === "no-restricted-imports")
    ).toBe(true);

    const illegalAggregatedSchema = await eslint.lintText(
      `import "@/shared/db/schema";\nexport const x = 1;\n`,
      { filePath: path.resolve(process.cwd(), "src/modules/engagement/__probe_schema__.ts") }
    );
    expect(illegalAggregatedSchema[0]?.errorCount).toBeGreaterThan(0);

    const legalPublicImport = await eslint.lintText(
      `import { IDENTITY_MODULE } from "@/modules/identity";\nexport const mod = IDENTITY_MODULE;\n`,
      { filePath: path.resolve(process.cwd(), "src/modules/discussion/__probe_legal__.ts") }
    );
    expect(legalPublicImport[0]?.errorCount).toBe(0);
  });
});
