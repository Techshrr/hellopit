import { and, asc, eq, inArray, lt } from "drizzle-orm";
import type Redis from "ioredis";
import type { ObjectStorageAdapter } from "@/shared/adapters";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { consumeRateLimit } from "@/shared/security";
import { MediaError } from "./errors";
import { processUploadedImage } from "./image-processor";
import { mediaAssets } from "./schema";

export interface MediaDeps {
  db: Database;
  redis: Redis;
  objectStorageAdapter: ObjectStorageAdapter;
  clock?: Clock;
  maxUploadBytes?: number;
  maxDimension?: number;
  orphanTtlHours?: number;
}

export interface PublicMediaAsset {
  publicId: string;
  url: string;
  contentType: string;
  width: number;
  height: number;
  sizeBytes: number;
  status: string;
}

function buildStorageKey(now: Date, publicId: string, extension: string): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `images/${year}/${month}/${publicId}.${extension}`;
}

/**
 * 上传并重编码安全图片，写入对象存储及 media_assets 元数据表（初始为 unreferenced）。
 */
export async function uploadImageAsset(
  deps: MediaDeps,
  input: {
    uploaderAccountId: number;
    buffer: Uint8Array;
    remoteIp?: string;
    rateLimitPerWindow?: number;
  }
): Promise<PublicMediaAsset> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ipKey = input.remoteIp?.trim() || "unknown";
  const limit = input.rateLimitPerWindow ?? 20;

  const [userRate, ipRate] = await Promise.all([
    consumeRateLimit(deps.redis, `media:upload:acct:${input.uploaderAccountId}`, {
      limit,
      windowSeconds: 300,
    }),
    consumeRateLimit(deps.redis, `media:upload:ip:${ipKey}`, {
      limit: limit * 2,
      windowSeconds: 300,
    }),
  ]);

  if (!userRate.allowed || !ipRate.allowed) {
    throw new MediaError("UPLOAD_RATE_LIMITED", 429, "图片上传过于频繁，请稍后再试");
  }

  const processed = await processUploadedImage(input.buffer, {
    maxBytes: deps.maxUploadBytes,
    maxDimension: deps.maxDimension,
  });

  return withPublicIdCollisionRetry(async (publicId) => {
    const key = buildStorageKey(now, publicId, processed.extension);
    const stored = await deps.objectStorageAdapter.putObject({
      key,
      body: processed.buffer,
      contentType: processed.contentType,
      cacheControl: "public, max-age=31536000, immutable",
    });

    try {
      const inserted = await deps.db
        .insert(mediaAssets)
        .values({
          publicId,
          uploaderAccountId: input.uploaderAccountId,
          storageKey: stored.key,
          url: stored.url,
          contentType: processed.contentType,
          width: processed.width,
          height: processed.height,
          sizeBytes: processed.sizeBytes,
          status: "unreferenced",
          createdAt: now,
        })
        .returning({
          publicId: mediaAssets.publicId,
          url: mediaAssets.url,
          contentType: mediaAssets.contentType,
          width: mediaAssets.width,
          height: mediaAssets.height,
          sizeBytes: mediaAssets.sizeBytes,
          status: mediaAssets.status,
        });

      return inserted[0]!;
    } catch (err) {
      await deps.objectStorageAdapter.deleteObject(stored.key).catch(() => undefined);
      throw err;
    }
  });
}

/**
 * 标记已上传图片被 Topic / Reply 引用，保护其不被孤儿图清理任务删除。
 */
export async function markMediaAssetsReferenced(
  db: Pick<Database, "update">,
  input: {
    assetPublicIds: string[];
    uploaderAccountId: number;
    targetType: "topic" | "reply";
    targetId: number;
  }
): Promise<number> {
  const uniqueIds = Array.from(new Set(input.assetPublicIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return 0;
  }

  const updated = await db
    .update(mediaAssets)
    .set({
      status: "referenced",
      referencedByType: input.targetType,
      referencedById: input.targetId,
    })
    .where(
      and(
        inArray(mediaAssets.publicId, uniqueIds),
        eq(mediaAssets.uploaderAccountId, input.uploaderAccountId),
        eq(mediaAssets.status, "unreferenced")
      )
    )
    .returning({ id: mediaAssets.id });

  return updated.length;
}

export async function listMediaAssetsByPublicIds(
  db: Pick<Database, "select">,
  assetPublicIds: string[]
): Promise<PublicMediaAsset[]> {
  const uniqueIds = Array.from(new Set(assetPublicIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return [];
  }

  return db
    .select({
      publicId: mediaAssets.publicId,
      url: mediaAssets.url,
      contentType: mediaAssets.contentType,
      width: mediaAssets.width,
      height: mediaAssets.height,
      sizeBytes: mediaAssets.sizeBytes,
      status: mediaAssets.status,
    })
    .from(mediaAssets)
    .where(inArray(mediaAssets.publicId, uniqueIds));
}

/**
 * 清理过期且未被引用的孤儿图片（幂等操作：先删对象存储再状态置为 deleted）。
 */
export async function cleanupOrphanMediaAssets(
  deps: Pick<MediaDeps, "db" | "objectStorageAdapter" | "clock" | "orphanTtlHours">,
  options: { olderThanHours?: number; batchSize?: number } = {}
): Promise<{ scanned: number; deleted: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const ttlHours = options.olderThanHours ?? deps.orphanTtlHours ?? 24;
  const batchSize = options.batchSize ?? 50;
  const cutoff = new Date(now.getTime() - ttlHours * 60 * 60 * 1000);

  const candidates = await deps.db
    .select({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.status, "unreferenced"),
        lt(mediaAssets.createdAt, cutoff)
      )
    )
    .orderBy(asc(mediaAssets.createdAt), asc(mediaAssets.id))
    .limit(batchSize);

  let deletedCount = 0;
  for (const item of candidates) {
    await deps.objectStorageAdapter.deleteObject(item.storageKey);

    const updated = await deps.db
      .update(mediaAssets)
      .set({
        status: "deleted",
        deletedAt: now,
      })
      .where(
        and(
          eq(mediaAssets.id, item.id),
          eq(mediaAssets.status, "unreferenced")
        )
      )
      .returning({ id: mediaAssets.id });

    if (updated.length > 0) {
      deletedCount += 1;
    }
  }

  return {
    scanned: candidates.length,
    deleted: deletedCount,
  };
}

/**
 * 供法定/隐私物理清除调用：删除关联目标在对象存储中的真实文件与数据库记录。
 */
export async function purgeMediaAssetsByTarget(
  deps: Pick<MediaDeps, "db" | "objectStorageAdapter">,
  input: { targetType: "topic" | "reply"; targetId: number }
): Promise<{ deletedCount: number; deletedKeys: string[] }> {
  const rows = await deps.db
    .select({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.referencedByType, input.targetType),
        eq(mediaAssets.referencedById, input.targetId)
      )
    );

  const deletedKeys: string[] = [];
  for (const row of rows) {
    await deps.objectStorageAdapter.deleteObject(row.storageKey);
    deletedKeys.push(row.storageKey);
  }

  if (rows.length > 0) {
    await deps.db
      .delete(mediaAssets)
      .where(
        and(
          eq(mediaAssets.referencedByType, input.targetType),
          eq(mediaAssets.referencedById, input.targetId)
        )
      );
  }

  return {
    deletedCount: deletedKeys.length,
    deletedKeys,
  };
}
