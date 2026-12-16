import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type Redis from "ioredis";
import sharp, { type Metadata } from "sharp";
import { getDb, type Database } from "../db";
import { systemConfigs } from "../db/system-schema";
import { getSystemConfig, upsertSystemConfig } from "../config/system-config-store";
import { getRedis } from "../redis";
import {
  BRAND_ASSET_SLOTS,
  BRAND_ASSET_SPECS,
  buildBrandAssetUrl,
  createDefaultSiteBasicSettings,
  createEmptyPublicSiteBranding,
  DEFAULT_SITE_BASIC_SETTINGS,
  isBrandAssetSlot,
  type BrandAssetMeta,
  type BrandAssetSlot,
  type PublicSiteBranding,
  type SiteBasicSettings,
} from "./specs";

export const SITE_BRANDING_CONFIG_KEY = "site.branding" as const;
export const SITE_BRANDING_ASSET_KEY_PREFIX = "site.branding.asset." as const;
export const SITE_BRANDING_REDIS_KEY = "site:branding:meta:v1" as const;
export const SITE_SETTINGS_CONFIG_KEY = "site.settings" as const;
export const SITE_SETTINGS_REDIS_KEY = "site:settings:v1" as const;

type AllowedSourceFormat = "png" | "jpeg" | "webp";

export class BrandAssetError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "BrandAssetError";
    this.code = code;
    this.status = status;
  }
}

interface StoredBrandAssetPayload {
  slot: BrandAssetSlot;
  version: string;
  contentType: "image/png" | "image/jpeg";
  width: number;
  height: number;
  sizeBytes: number;
  updatedAt: string;
  dataBase64: string;
}

export interface ProcessedBrandAsset {
  slot: BrandAssetSlot;
  buffer: Uint8Array;
  contentType: "image/png" | "image/jpeg";
  width: number;
  height: number;
  sizeBytes: number;
  version: string;
}

function isLikelySvgOrScriptPayload(buffer: Uint8Array): boolean {
  const head = Buffer.from(buffer.subarray(0, 512))
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();

  return (
    head.startsWith("<svg") ||
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.startsWith("<script") ||
    (head.startsWith("<?xml") && head.includes("<svg"))
  );
}

function detectAllowedBrandImageFormat(buffer: Uint8Array): AllowedSourceFormat {
  if (buffer.byteLength === 0) {
    throw new BrandAssetError("EMPTY_FILE", 400, "上传的品牌图片内容不能为空");
  }

  if (isLikelySvgOrScriptPayload(buffer)) {
    throw new BrandAssetError(
      "SVG_NOT_ALLOWED",
      400,
      "出于安全考虑禁止上传 SVG 或脚本载荷，请上传 PNG、JPEG 或 WebP 格式图片"
    );
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.byteLength >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // JPEG: FF D8 FF
  if (
    buffer.byteLength >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "jpeg";
  }

  // WebP: RIFF....WEBP
  if (buffer.byteLength >= 12) {
    const riff = Buffer.from(buffer.subarray(0, 4)).toString("ascii");
    const webp = Buffer.from(buffer.subarray(8, 12)).toString("ascii");
    if (riff === "RIFF" && webp === "WEBP") {
      return "webp";
    }
  }

  throw new BrandAssetError(
    "UNSUPPORTED_BRAND_IMAGE_FORMAT",
    400,
    "品牌资产仅支持真实 PNG、JPEG 或 WebP 图片格式"
  );
}

/**
 * 校验并规范化网站品牌资产图片：
 * - 校验文件大小与魔数头（拒绝 SVG/HTML/可执行载荷）；
 * - 使用 sharp 真实解码校验尺寸范围并防像素炸弹；
 * - 剥离全部 EXIF/GPS 元数据后重编码为安全无害的标准 PNG（分享封面若原图为 JPEG 则保留无 EXIF JPEG）。
 */
export async function processBrandAssetUpload(
  slot: BrandAssetSlot,
  inputBuffer: Uint8Array
): Promise<ProcessedBrandAsset> {
  const spec = BRAND_ASSET_SPECS[slot];
  if (inputBuffer.byteLength > spec.maxBytes) {
    const limitLabel =
      spec.maxBytes >= 1024 * 1024
        ? `${(spec.maxBytes / (1024 * 1024)).toFixed(0)} MB`
        : `${Math.round(spec.maxBytes / 1024)} KB`;
    throw new BrandAssetError(
      "BRAND_FILE_TOO_LARGE",
      413,
      `「${spec.label}」体积超出限制（最大允许 ${limitLabel}）`
    );
  }

  const magicFormat = detectAllowedBrandImageFormat(inputBuffer);
  const rawBuffer = Buffer.from(inputBuffer);
  const maxPixels = spec.maxWidth * spec.maxHeight;

  let metadata: Metadata;
  try {
    metadata = await sharp(rawBuffer, {
      limitInputPixels: maxPixels,
      failOn: "error",
    }).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("pixel limit")) {
      throw new BrandAssetError(
        "BRAND_IMAGE_DIMENSIONS_EXCEEDED",
        400,
        `「${spec.label}」总像素过高，请按推荐尺寸压缩后再上传`
      );
    }
    throw new BrandAssetError("INVALID_BRAND_IMAGE", 400, "品牌图片解码失败或文件已损坏");
  }

  if (metadata.format !== magicFormat) {
    throw new BrandAssetError(
      "IMAGE_FORMAT_MISMATCH",
      400,
      "图片真实解码格式与文件头签名不一致"
    );
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (
    width < spec.minWidth ||
    height < spec.minHeight ||
    width > spec.maxWidth ||
    height > spec.maxHeight
  ) {
    throw new BrandAssetError(
      "BRAND_IMAGE_DIMENSIONS_INVALID",
      400,
      `「${spec.label}」尺寸需在 ${spec.minWidth}×${spec.minHeight} 至 ${spec.maxWidth}×${spec.maxHeight} 像素之间（当前为 ${width}×${height}）`
    );
  }

  try {
    const pipeline = sharp(rawBuffer, {
      limitInputPixels: maxPixels,
      failOn: "error",
    }).rotate();

    const useJpeg = slot === "og_image" && magicFormat === "jpeg";
    const { data, info } = useJpeg
      ? await pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer({ resolveWithObject: true })
      : await pipeline.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });

    const contentType: "image/png" | "image/jpeg" = useJpeg ? "image/jpeg" : "image/png";
    const version = crypto.createHash("sha256").update(data).digest("hex").slice(0, 12);

    return {
      slot,
      buffer: new Uint8Array(data),
      contentType,
      width: info.width,
      height: info.height,
      sizeBytes: data.byteLength,
      version,
    };
  } catch {
    throw new BrandAssetError("BRAND_IMAGE_REENCODE_FAILED", 400, "品牌图片安全重编码失败");
  }
}

function normalizeBrandingMetaRecord(raw: unknown): PublicSiteBranding {
  const base = createEmptyPublicSiteBranding();
  if (!raw || typeof raw !== "object") {
    return base;
  }

  const obj = raw as Record<string, unknown>;
  const rawAssets =
    obj.assets && typeof obj.assets === "object"
      ? (obj.assets as Record<string, unknown>)
      : {};

  for (const slot of BRAND_ASSET_SLOTS) {
    const entry = rawAssets[slot];
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const version = typeof item.version === "string" ? item.version.trim() : "";
    const width = typeof item.width === "number" ? item.width : 0;
    const height = typeof item.height === "number" ? item.height : 0;
    const sizeBytes = typeof item.sizeBytes === "number" ? item.sizeBytes : 0;
    const updatedAt = typeof item.updatedAt === "string" ? item.updatedAt : "";
    const contentType =
      item.contentType === "image/jpeg" || item.contentType === "image/png"
        ? item.contentType
        : "image/png";

    if (version && width > 0 && height > 0) {
      base.assets[slot] = {
        slot,
        version,
        contentType,
        width,
        height,
        sizeBytes,
        updatedAt,
        url: buildBrandAssetUrl(slot, version),
      };
    }
  }

  base.updatedAt = typeof obj.updatedAt === "string" ? obj.updatedAt : null;
  return base;
}

async function readBrandingFromRedis(redis?: Redis): Promise<PublicSiteBranding | null> {
  if (!redis) return null;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const cached = await redis.get(SITE_BRANDING_REDIS_KEY);
    if (!cached) return null;
    return normalizeBrandingMetaRecord(JSON.parse(cached));
  } catch {
    return null;
  }
}

async function writeBrandingToRedis(
  branding: PublicSiteBranding,
  redis?: Redis
): Promise<void> {
  if (!redis) return;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.set(SITE_BRANDING_REDIS_KEY, JSON.stringify(branding), "EX", 300);
  } catch {
    // 缓存写入失败不阻断正常响应
  }
}

async function invalidateBrandingRedis(redis?: Redis): Promise<void> {
  if (!redis) return;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.del(SITE_BRANDING_REDIS_KEY);
  } catch {
    // 忽略缓存失效网络抖动
  }
}

export async function getPublicSiteBranding(
  db: Pick<Database, "select">,
  redis?: Redis
): Promise<PublicSiteBranding> {
  const fromCache = await readBrandingFromRedis(redis);
  if (fromCache) return fromCache;

  const raw = await getSystemConfig<PublicSiteBranding>(db, SITE_BRANDING_CONFIG_KEY);
  const normalized = normalizeBrandingMetaRecord(raw);
  await writeBrandingToRedis(normalized, redis);
  return normalized;
}

export async function safeGetPublicSiteBranding(): Promise<PublicSiteBranding> {
  try {
    return await getPublicSiteBranding(getDb(), getRedis());
  } catch {
    return createEmptyPublicSiteBranding();
  }
}

export async function upsertBrandAsset(
  deps: { db: Database; redis?: Redis },
  input: {
    slot: BrandAssetSlot;
    buffer: Uint8Array;
  }
): Promise<{ asset: BrandAssetMeta; branding: PublicSiteBranding }> {
  const processed = await processBrandAssetUpload(input.slot, input.buffer);
  const nowIso = new Date().toISOString();

  const payload: StoredBrandAssetPayload = {
    slot: processed.slot,
    version: processed.version,
    contentType: processed.contentType,
    width: processed.width,
    height: processed.height,
    sizeBytes: processed.sizeBytes,
    updatedAt: nowIso,
    dataBase64: Buffer.from(processed.buffer).toString("base64"),
  };

  const nextMeta: BrandAssetMeta = {
    slot: processed.slot,
    version: processed.version,
    contentType: processed.contentType,
    width: processed.width,
    height: processed.height,
    sizeBytes: processed.sizeBytes,
    updatedAt: nowIso,
    url: buildBrandAssetUrl(processed.slot, processed.version),
  };

  const branding = await deps.db.transaction(async (tx) => {
    await upsertSystemConfig(
      tx,
      `${SITE_BRANDING_ASSET_KEY_PREFIX}${processed.slot}`,
      payload,
      `网站品牌资产二进制存储 (${processed.slot})`
    );

    const existing = normalizeBrandingMetaRecord(
      await getSystemConfig<PublicSiteBranding>(tx, SITE_BRANDING_CONFIG_KEY)
    );
    existing.updatedAt = nowIso;
    existing.assets[processed.slot] = nextMeta;

    await upsertSystemConfig(
      tx,
      SITE_BRANDING_CONFIG_KEY,
      existing,
      "全站网站品牌资产与缓存版本号元数据"
    );

    return existing;
  });

  await invalidateBrandingRedis(deps.redis);
  await writeBrandingToRedis(branding, deps.redis);

  return { asset: nextMeta, branding };
}

export async function resetBrandAsset(
  deps: { db: Database; redis?: Redis },
  slot: BrandAssetSlot
): Promise<PublicSiteBranding> {
  if (!isBrandAssetSlot(slot)) {
    throw new BrandAssetError("INVALID_BRAND_SLOT", 400, "无效的品牌资产槽位");
  }

  const nowIso = new Date().toISOString();
  const branding = await deps.db.transaction(async (tx) => {
    await tx
      .delete(systemConfigs)
      .where(eq(systemConfigs.key, `${SITE_BRANDING_ASSET_KEY_PREFIX}${slot}`));

    const existing = normalizeBrandingMetaRecord(
      await getSystemConfig<PublicSiteBranding>(tx, SITE_BRANDING_CONFIG_KEY)
    );
    existing.updatedAt = nowIso;
    existing.assets[slot] = null;

    await upsertSystemConfig(
      tx,
      SITE_BRANDING_CONFIG_KEY,
      existing,
      "全站网站品牌资产与缓存版本号元数据"
    );

    return existing;
  });

  await invalidateBrandingRedis(deps.redis);
  await writeBrandingToRedis(branding, deps.redis);
  return branding;
}

export async function getBrandAssetBinary(
  db: Pick<Database, "select">,
  slot: BrandAssetSlot
): Promise<{
  buffer: Uint8Array;
  contentType: "image/png" | "image/jpeg";
  version: string;
  updatedAt: string;
} | null> {
  if (!isBrandAssetSlot(slot)) return null;

  const raw = await getSystemConfig<StoredBrandAssetPayload>(
    db,
    `${SITE_BRANDING_ASSET_KEY_PREFIX}${slot}`
  );
  if (!raw || typeof raw.dataBase64 !== "string" || !raw.version) {
    return null;
  }

  const contentType =
    raw.contentType === "image/jpeg" || raw.contentType === "image/png"
      ? raw.contentType
      : "image/png";

  return {
    buffer: new Uint8Array(Buffer.from(raw.dataBase64, "base64")),
    contentType,
    version: raw.version,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

function readCleanString(
  value: unknown,
  fallback: string,
  maxLength: number,
  allowEmpty = false
): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed && !allowEmpty) return fallback;
  return trimmed.slice(0, maxLength);
}

function isSafeContactUrl(raw: string): boolean {
  if (!raw) return true;
  if (raw.startsWith("/") && !raw.startsWith("//")) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizeSiteSettings(raw: unknown): SiteBasicSettings {
  const base = createDefaultSiteBasicSettings();
  if (!raw || typeof raw !== "object") {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  const contactUrl = readCleanString(obj.contactUrl, base.contactUrl, 240, true);
  return {
    siteName: readCleanString(obj.siteName, DEFAULT_SITE_BASIC_SETTINGS.siteName, 40),
    shortName: readCleanString(obj.shortName, DEFAULT_SITE_BASIC_SETTINGS.shortName, 20),
    tagline: readCleanString(obj.tagline, DEFAULT_SITE_BASIC_SETTINGS.tagline, 120),
    description: readCleanString(obj.description, DEFAULT_SITE_BASIC_SETTINGS.description, 320),
    copyright: readCleanString(obj.copyright, DEFAULT_SITE_BASIC_SETTINGS.copyright, 120),
    contactEmail: readCleanString(obj.contactEmail, DEFAULT_SITE_BASIC_SETTINGS.contactEmail, 160, true),
    contactUrl: isSafeContactUrl(contactUrl) ? contactUrl : DEFAULT_SITE_BASIC_SETTINGS.contactUrl,
    seoTitleTemplate: readCleanString(
      obj.seoTitleTemplate,
      DEFAULT_SITE_BASIC_SETTINGS.seoTitleTemplate,
      80
    ),
    seoKeywords: readCleanString(obj.seoKeywords, DEFAULT_SITE_BASIC_SETTINGS.seoKeywords, 240, true),
    seoDescription: readCleanString(
      obj.seoDescription,
      DEFAULT_SITE_BASIC_SETTINGS.seoDescription,
      320,
      true
    ),
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : null,
  };
}

async function readSiteSettingsFromRedis(redis?: Redis): Promise<SiteBasicSettings | null> {
  if (!redis) return null;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const cached = await redis.get(SITE_SETTINGS_REDIS_KEY);
    if (!cached) return null;
    return normalizeSiteSettings(JSON.parse(cached));
  } catch {
    return null;
  }
}

async function writeSiteSettingsToRedis(
  settings: SiteBasicSettings,
  redis?: Redis
): Promise<void> {
  if (!redis) return;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.set(SITE_SETTINGS_REDIS_KEY, JSON.stringify(settings), "EX", 300);
  } catch {
    // 忽略缓存写入异常
  }
}

async function invalidateSiteSettingsRedis(redis?: Redis): Promise<void> {
  if (!redis) return;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.del(SITE_SETTINGS_REDIS_KEY);
  } catch {
    // 忽略缓存清理异常
  }
}

export async function getPublicSiteSettings(
  db: Pick<Database, "select">,
  redis?: Redis
): Promise<SiteBasicSettings> {
  const cached = await readSiteSettingsFromRedis(redis);
  if (cached) return cached;

  const raw = await getSystemConfig<SiteBasicSettings>(db, SITE_SETTINGS_CONFIG_KEY);
  const normalized = normalizeSiteSettings(raw);
  await writeSiteSettingsToRedis(normalized, redis);
  return normalized;
}

export async function safeGetPublicSiteSettings(): Promise<SiteBasicSettings> {
  try {
    return await getPublicSiteSettings(getDb(), getRedis());
  } catch {
    return createDefaultSiteBasicSettings();
  }
}

export async function safeGetPublicSiteConfig(): Promise<{
  settings: SiteBasicSettings;
  branding: PublicSiteBranding;
}> {
  const [settings, branding] = await Promise.all([
    safeGetPublicSiteSettings(),
    safeGetPublicSiteBranding(),
  ]);
  return { settings, branding };
}

export interface UpdateSiteSettingsInput {
  siteName?: string;
  shortName?: string;
  tagline?: string;
  description?: string;
  copyright?: string;
  contactEmail?: string;
  contactUrl?: string;
  seoTitleTemplate?: string;
  seoKeywords?: string;
  seoDescription?: string;
}

export async function upsertSiteSettings(
  deps: { db: Database; redis?: Redis },
  input: UpdateSiteSettingsInput
): Promise<SiteBasicSettings> {
  const contactEmail =
    input.contactEmail !== undefined ? input.contactEmail.trim() : undefined;
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    throw new BrandAssetError("INVALID_CONTACT_EMAIL", 400, "官方联系邮箱格式不正确");
  }

  const contactUrl = input.contactUrl !== undefined ? input.contactUrl.trim() : undefined;
  if (contactUrl !== undefined && !isSafeContactUrl(contactUrl)) {
    throw new BrandAssetError(
      "INVALID_CONTACT_URL",
      400,
      "官方联系链接仅支持站内路径（以 / 开头）或 http/https 地址"
    );
  }

  const nowIso = new Date().toISOString();
  const next = await deps.db.transaction(async (tx) => {
    const existing = normalizeSiteSettings(
      await getSystemConfig<SiteBasicSettings>(tx, SITE_SETTINGS_CONFIG_KEY)
    );

    const merged: SiteBasicSettings = normalizeSiteSettings({
      ...existing,
      ...(input.siteName !== undefined ? { siteName: input.siteName } : {}),
      ...(input.shortName !== undefined ? { shortName: input.shortName } : {}),
      ...(input.tagline !== undefined ? { tagline: input.tagline } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.copyright !== undefined ? { copyright: input.copyright } : {}),
      ...(contactEmail !== undefined ? { contactEmail } : {}),
      ...(contactUrl !== undefined ? { contactUrl } : {}),
      ...(input.seoTitleTemplate !== undefined
        ? { seoTitleTemplate: input.seoTitleTemplate }
        : {}),
      ...(input.seoKeywords !== undefined ? { seoKeywords: input.seoKeywords } : {}),
      ...(input.seoDescription !== undefined
        ? { seoDescription: input.seoDescription }
        : {}),
      updatedAt: nowIso,
    });

    await upsertSystemConfig(
      tx,
      SITE_SETTINGS_CONFIG_KEY,
      merged,
      "全站网站基本名称、副标题、版权与 SEO 配置"
    );
    return merged;
  });

  await invalidateSiteSettingsRedis(deps.redis);
  await writeSiteSettingsToRedis(next, deps.redis);
  return next;
}

export async function resetSiteSettings(deps: {
  db: Database;
  redis?: Redis;
}): Promise<SiteBasicSettings> {
  const defaults = createDefaultSiteBasicSettings();
  await deps.db.delete(systemConfigs).where(eq(systemConfigs.key, SITE_SETTINGS_CONFIG_KEY));
  await invalidateSiteSettingsRedis(deps.redis);
  await writeSiteSettingsToRedis(defaults, deps.redis);
  return defaults;
}
