import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { systemClock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { consumeRateLimit } from "@/shared/security";
import { IdentityError } from "./errors";
import { accountAvatars, accounts } from "./schema";
import type { IdentityDeps } from "./service";

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_OUTPUT_SIZE = 256;

export interface PublicAvatarBinary {
  buffer: Uint8Array;
  contentType: string;
  version: string;
  width: number;
  height: number;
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

function assertAllowedAvatarMagic(buffer: Uint8Array): "png" | "jpeg" | "webp" {
  if (buffer.byteLength === 0) {
    throw new IdentityError("EMPTY_AVATAR", 400, "请选择要上传的头像图片");
  }
  if (buffer.byteLength > AVATAR_MAX_BYTES) {
    throw new IdentityError("AVATAR_TOO_LARGE", 400, "头像图片大小不能超过 2 MB");
  }
  if (isLikelySvgOrScriptPayload(buffer)) {
    throw new IdentityError(
      "AVATAR_FORMAT_NOT_ALLOWED",
      400,
      "出于安全考虑不支持 SVG 或脚本文件，请上传 PNG、JPEG 或 WebP 图片"
    );
  }

  // PNG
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
  // JPEG
  if (
    buffer.byteLength >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "jpeg";
  }
  // WebP
  if (
    buffer.byteLength >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "webp";
  }

  throw new IdentityError(
    "AVATAR_FORMAT_NOT_ALLOWED",
    400,
    "仅支持 PNG、JPEG 或 WebP 格式的头像图片"
  );
}

/**
 * 上传或更换当前账户头像：
 * - 校验魔数与大小（<= 2MB），严禁 SVG/HTML/XML；
 * - 经 sharp 真实解码、自动旋转、中心裁切为 256×256 WebP 并彻底剥离 EXIF/GPS；
 * - 生成 12 位 SHA-256 版本哈希用于强不可变缓存失效。
 */
export async function uploadAccountAvatar(
  deps: IdentityDeps,
  input: {
    accountId: number;
    accountPublicId: string;
    buffer: Uint8Array;
  }
): Promise<{ avatarUrl: string; version: string }> {
  const rate = await consumeRateLimit(
    deps.redis,
    `identity:avatar:upload:${input.accountId}`,
    { limit: 15, windowSeconds: 300 }
  );
  if (!rate.allowed) {
    throw new IdentityError("AVATAR_RATE_LIMITED", 429, "头像更换过于频繁，请稍后再试");
  }

  assertAllowedAvatarMagic(input.buffer);

  let outputBuffer: Buffer;
  try {
    const sharpModule = await import("sharp");
    const sharp = sharpModule.default;
    outputBuffer = await sharp(input.buffer, {
      limitInputPixels: 16_000_000,
      failOn: "error",
    })
      .rotate()
      .resize(AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE, {
        fit: "cover",
        position: "centre",
      })
      .webp({ quality: 86 })
      .toBuffer();
  } catch {
    throw new IdentityError(
      "AVATAR_DECODE_FAILED",
      400,
      "无法解析该图片文件，请更换为有效的 PNG、JPEG 或 WebP 图片"
    );
  }

  const version = crypto
    .createHash("sha256")
    .update(outputBuffer)
    .digest("hex")
    .slice(0, 12);
  const avatarUrl = `/api/v1/users/avatar/${encodeURIComponent(input.accountPublicId)}?v=${version}`;
  const now = (deps.clock ?? systemClock).now();
  const dataBase64 = outputBuffer.toString("base64");

  await deps.db.transaction(async (tx) => {
    await tx
      .insert(accountAvatars)
      .values({
        accountId: input.accountId,
        version,
        contentType: "image/webp",
        width: AVATAR_OUTPUT_SIZE,
        height: AVATAR_OUTPUT_SIZE,
        sizeBytes: outputBuffer.byteLength,
        dataBase64,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: accountAvatars.accountId,
        set: {
          version,
          contentType: "image/webp",
          width: AVATAR_OUTPUT_SIZE,
          height: AVATAR_OUTPUT_SIZE,
          sizeBytes: outputBuffer.byteLength,
          dataBase64,
          updatedAt: now,
        },
      });

    await tx
      .update(accounts)
      .set({ avatarUrl, updatedAt: now })
      .where(and(eq(accounts.id, input.accountId), isNull(accounts.deletedAt)));
  });

  return { avatarUrl, version };
}

/**
 * 删除当前账户自定义头像，恢复默认首字母头像。
 */
export async function deleteAccountAvatar(
  deps: IdentityDeps,
  input: { accountId: number }
): Promise<{ avatarUrl: null }> {
  const now = (deps.clock ?? systemClock).now();
  await deps.db.transaction(async (tx) => {
    await tx.delete(accountAvatars).where(eq(accountAvatars.accountId, input.accountId));
    await tx
      .update(accounts)
      .set({ avatarUrl: null, updatedAt: now })
      .where(eq(accounts.id, input.accountId));
  });
  return { avatarUrl: null };
}

/**
 * 公开读取某有效账户的头像二进制（已注销账户不对外返回）。
 */
export async function getPublicAccountAvatarBinary(
  db: Database,
  accountPublicId: string
): Promise<PublicAvatarBinary | null> {
  const rows = await db
    .select({
      dataBase64: accountAvatars.dataBase64,
      contentType: accountAvatars.contentType,
      version: accountAvatars.version,
      width: accountAvatars.width,
      height: accountAvatars.height,
    })
    .from(accountAvatars)
    .innerJoin(accounts, eq(accountAvatars.accountId, accounts.id))
    .where(
      and(
        eq(accounts.publicId, accountPublicId.trim()),
        isNull(accounts.deletedAt)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    buffer: new Uint8Array(Buffer.from(row.dataBase64, "base64")),
    contentType: row.contentType,
    version: row.version,
    width: row.width,
    height: row.height,
  };
}

/**
 * 读取账户当前头像 URL（用于个人资料设置页）。
 */
export async function getAccountAvatarUrl(
  db: Database,
  accountId: number
): Promise<string | null> {
  const rows = await db
    .select({ avatarUrl: accounts.avatarUrl })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1);
  return rows[0]?.avatarUrl ?? null;
}
