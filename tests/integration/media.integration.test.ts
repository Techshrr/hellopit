import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  cleanupOrphanMediaAssets,
  listMediaAssetsByPublicIds,
  markMediaAssetsReferenced,
  uploadImageAsset,
  type MediaDeps,
} from "@/modules/media";
import { FakeObjectStorageAdapter } from "@/shared/adapters";
import { FakeClock } from "@/shared/clock";
import { createDatabase, createPool } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { runWithJobIdempotency } from "@/shared/outbox";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

describe("T08 Media 上传、限流、引用保护与 Worker 孤儿图清理集成测试", () => {
  const pool = createPool(databaseUrl);
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const storage = new FakeObjectStorageAdapter("https://cdn.hellopit.invalid");
  const clock = new FakeClock(new Date("2026-03-01T00:00:00.000Z"));

  const makeDeps = (): MediaDeps => ({
    db,
    redis,
    objectStorageAdapter: storage,
    clock,
    maxUploadBytes: 2 * 1024 * 1024,
    maxDimension: 2048,
    orphanTtlHours: 24,
  });

  async function cleanup() {
    storage.clear();
    clock.setNow(new Date("2026-03-01T00:00:00.000Z"));
    await pool.query("DELETE FROM media_assets WHERE uploader_account_id IN (990801, 990802)");
    await pool.query("DELETE FROM processed_jobs WHERE job_key LIKE 't08-cleanup-%'");
    const keys = [
      ...(await redis.keys("*990801*")),
      ...(await redis.keys("*990802*")),
      ...(await redis.keys("*10.80.*")),
    ];
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }

  beforeAll(async () => {
    await runMigrationsWithLock(pool);
  });

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it("应上传转码入库、支持引用绑定、并在过期后幂等清理未引用孤儿图而不误删已引用图片", async () => {
    const deps = makeDeps();
    const pngBuf = await sharp({
      create: { width: 32, height: 24, channels: 4, background: { r: 50, g: 120, b: 180, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const orphanAsset = await uploadImageAsset(deps, {
      uploaderAccountId: 990801,
      buffer: pngBuf,
      remoteIp: "10.80.0.1",
    });
    const usedAsset = await uploadImageAsset(deps, {
      uploaderAccountId: 990801,
      buffer: pngBuf,
      remoteIp: "10.80.0.1",
    });

    expect(orphanAsset.contentType).toBe("image/webp");
    expect(orphanAsset.status).toBe("unreferenced");
    expect(storage.size()).toBe(2);

    // 绑定其中一张为 Topic 已引用图片
    const marked = await markMediaAssetsReferenced(db, {
      assetPublicIds: [usedAsset.publicId],
      uploaderAccountId: 990801,
      targetType: "topic",
      targetId: 1001,
    });
    expect(marked).toBe(1);

    // 12 小时内尚未到期，不清理
    clock.advanceBy(12 * 60 * 60 * 1000);
    const earlyRun = await cleanupOrphanMediaAssets(deps);
    expect(earlyRun.deleted).toBe(0);
    expect(storage.size()).toBe(2);

    // 推进至 25 小时后执行幂等清理：仅清理 orphanAsset，保护 usedAsset
    clock.advanceBy(13 * 60 * 60 * 1000);
    const job1 = await runWithJobIdempotency(db, "t08-cleanup-run-1", "hellopit_default", async () =>
      cleanupOrphanMediaAssets(deps)
    );
    expect(job1.executed).toBe(true);
    if (job1.executed) {
      expect(job1.result.deleted).toBeGreaterThanOrEqual(1);
    }

    // 重复投递同 Job 必须幂等去重
    const job1Dup = await runWithJobIdempotency(db, "t08-cleanup-run-1", "hellopit_default", async () =>
      cleanupOrphanMediaAssets(deps)
    );
    expect(job1Dup).toEqual({ executed: false, deduplicated: true });

    const rows = await listMediaAssetsByPublicIds(db, [orphanAsset.publicId, usedAsset.publicId]);
    const orphanRow = rows.find((r) => r.publicId === orphanAsset.publicId);
    const usedRow = rows.find((r) => r.publicId === usedAsset.publicId);
    expect(orphanRow?.status).toBe("deleted");
    expect(usedRow?.status).toBe("referenced");
    expect(storage.size()).toBe(1);
  });

  it("触发单账户上传速率上限时应返回 UPLOAD_RATE_LIMITED", async () => {
    const deps = makeDeps();
    const pngBuf = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();

    await uploadImageAsset(deps, {
      uploaderAccountId: 990802,
      buffer: pngBuf,
      remoteIp: "10.80.0.2",
      rateLimitPerWindow: 2,
    });
    await uploadImageAsset(deps, {
      uploaderAccountId: 990802,
      buffer: pngBuf,
      remoteIp: "10.80.0.2",
      rateLimitPerWindow: 2,
    });

    await expect(
      uploadImageAsset(deps, {
        uploaderAccountId: 990802,
        buffer: pngBuf,
        remoteIp: "10.80.0.2",
        rateLimitPerWindow: 2,
      })
    ).rejects.toMatchObject({ code: "UPLOAD_RATE_LIMITED", status: 429 });
  });
});
