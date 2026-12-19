import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertRequiredLegalAcceptances,
  LEGAL_DOCUMENT_CATALOG,
  listPublicLegalDocuments,
  publishLegalDocumentVersion,
  recordLegalAcceptances,
} from "@/modules/legal";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

describe("V2-T04 不可变法律文档版本、SQL 防篡改触发器与 409 重签门禁集成测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t04_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    return { pool, db: createDatabase(pool) };
  }

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
    await adminPool.query("SELECT 1");
  });

  afterAll(async () => {
    for (const dbName of createdDbs) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName]
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminPool.end();
  });

  it("完整提供 8 份固定法律文档（en 缺失回退 zh-CN），SQL 触发器阻断原位修改与删除，重大修订强制 409 并随签署解锁", async () => {
    const { pool, db } = await createScratchDb("immutable");
    try {
      expect(LEGAL_DOCUMENT_CATALOG).toHaveLength(8);

      // 1. 首次查询在 en 下，初始只有 zh-CN 模板版，必须回退 zh-CN
      const docsEn = await listPublicLegalDocuments(db, { locale: "en" });
      expect(docsEn).toHaveLength(8);
      for (const doc of docsEn) {
        expect(doc.activeVersion).not.toBeNull();
        expect(doc.activeVersion!.effectiveLocale).toBe("zh-CN");
        expect(doc.activeVersion!.fallbackUsed).toBe(true);
      }

      // 2. 发布 v1.0.0 重大修订版本（isMajorRevision: true）
      const published = await publishLegalDocumentVersion(
        { db },
        {
          actorAccountId: 1,
          slug: "terms-of-service",
          version: "1.0.0",
          locale: "zh-CN",
          title: "HelloPit 服务条款 1.0.0",
          summary: "正式条款上线",
          bodyMarkdown: "# 服务条款 v1.0.0\n明确社区规则。",
          isMajorRevision: true,
        }
      );
      expect(published.version).toBe("1.0.0");

      // 同 (document_id, version, locale) 禁止原位覆写
      await expect(
        publishLegalDocumentVersion(
          { db },
          {
            actorAccountId: 1,
            slug: "terms-of-service",
            version: "1.0.0",
            locale: "zh-CN",
            title: "篡改版",
            summary: "篡改",
            bodyMarkdown: "tampered",
            isMajorRevision: true,
          }
        )
      ).rejects.toMatchObject({ code: "LEGAL_VERSION_IMMUTABLE", status: 409 });

      // 3. 数据库级触发器必须拒绝任何 UPDATE 或 DELETE
      await expect(
        pool.query(
          `UPDATE legal_document_versions SET body_markdown = 'hacked' WHERE public_id = $1`,
          [published.publicId]
        )
      ).rejects.toThrow(/immutable/i);

      await expect(
        pool.query(`DELETE FROM legal_document_versions WHERE public_id = $1`, [
          published.publicId,
        ])
      ).rejects.toThrow(/immutable/i);

      // 4. 未签署账号在受控操作前被拦 409 LEGAL_ACCEPTANCE_REQUIRED
      await expect(
        assertRequiredLegalAcceptances(db, 1001, "community_write")
      ).rejects.toMatchObject({
        code: "LEGAL_ACCEPTANCE_REQUIRED",
        status: 409,
      });

      // 5. 签署条款（幂等两次 + 独立可选 Cookie 偏好记录）
      await recordLegalAcceptances(
        { db },
        {
          accountId: 1001,
          actionContext: "major_reacceptance",
          items: [{ slug: "terms-of-service", version: "1.0.0", locale: "zh-CN" }],
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
          optionalConsents: [
            { category: "cookie_preferences", granted: false, locale: "zh-CN" },
          ],
        }
      );
      await recordLegalAcceptances(
        { db },
        {
          accountId: 1001,
          actionContext: "major_reacceptance",
          items: [{ slug: "terms-of-service", version: "1.0.0", locale: "zh-CN" }],
        }
      );

      // 6. 签署后立刻放行
      await expect(
        assertRequiredLegalAcceptances(db, 1001, "community_write")
      ).resolves.toBeUndefined();
    } finally {
      await pool.end();
    }
  });

  it("单调递增时钟下冷启动播种 listPublicLegalDocuments 绝不返回 activeVersion: null", async () => {
    const { pool, db } = await createScratchDb("clock");
    try {
      let ticks = 0;
      const baseMs = Date.UTC(2026, 11, 19, 4, 0, 0);
      const monotonicClock = {
        now: () => {
          ticks += 1;
          return new Date(baseMs + ticks * 5);
        },
        nowMs: () => {
          ticks += 1;
          return baseMs + ticks * 5;
        },
      };
      const docs = await listPublicLegalDocuments(db, {
        locale: "zh-CN",
        clock: monotonicClock,
      });
      expect(docs).toHaveLength(8);
      for (const doc of docs) {
        expect(doc.activeVersion).not.toBeNull();
        expect(doc.activeVersion!.effectiveLocale).toBe("zh-CN");
      }
    } finally {
      await pool.end();
    }
  });
});
