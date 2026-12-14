import crypto from "node:crypto";
import {
  FakeObjectStorageAdapter,
  S3ObjectStorageAdapter,
  type ObjectStorageAdapter,
} from "@/shared/adapters/object-storage";
import { getEnv, type AppEnv } from "@/shared/env";
import { MerchantError } from "./errors";

const ALLOWED_EVIDENCE_MAGIC: Array<{ mime: string; check: (buf: Uint8Array) => boolean }> = [
  {
    mime: "image/png",
    check: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  {
    mime: "image/jpeg",
    check: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: "application/pdf",
    check: (b) => b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46,
  },
];

const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

/**
 * 物理/逻辑完全隔离于 V1 公开媒体（media）桶的私有认证敏件存储实例，
 * 绝不生成公开 CDN URL，并强制只存 AES-256-GCM 密文。
 */
let sharedPrivateFakeEvidenceStorage: FakeObjectStorageAdapter | null = null;

export function getSharedPrivateFakeEvidenceStorage(): FakeObjectStorageAdapter {
  if (!sharedPrivateFakeEvidenceStorage) {
    sharedPrivateFakeEvidenceStorage = new FakeObjectStorageAdapter(
      "private-evidence://isolated.internal"
    );
  }
  return sharedPrivateFakeEvidenceStorage;
}

export function createPrivateEvidenceStorageAdapter(
  env: AppEnv = getEnv()
): ObjectStorageAdapter {
  if (env.MEDIA_STORAGE_MODE === "s3") {
    const privateBucket = env.MERCHANT_EVIDENCE_S3_BUCKET ?? env.S3_BUCKET;
    if (!env.S3_ENDPOINT || !privateBucket || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new MerchantError(
        "EVIDENCE_STORAGE_CONFIG_MISSING",
        500,
        "S3 私有敏件隔离存储配置不完整"
      );
    }
    return new S3ObjectStorageAdapter({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: privateBucket,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      publicBaseUrl: "private-evidence://isolated.internal",
      forcePathStyle: env.S3_FORCE_PATH_STYLE ?? true,
    });
  }
  return getSharedPrivateFakeEvidenceStorage();
}

export function detectAllowedEvidenceMimeType(bytes: Uint8Array): string {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_EVIDENCE_BYTES) {
    throw new MerchantError(
      "INVALID_EVIDENCE_FILE",
      400,
      "认证材料文件大小须大于 0 且不超过 10MB"
    );
  }
  for (const spec of ALLOWED_EVIDENCE_MAGIC) {
    if (spec.check(bytes)) {
      return spec.mime;
    }
  }
  throw new MerchantError(
    "UNSUPPORTED_EVIDENCE_FORMAT",
    400,
    "认证材料仅支持经 Magic Bytes 校验的 PNG、JPEG 或 PDF 文件（严禁 SVG/HTML）"
  );
}

function deriveAes256Key(rawKey: string): Buffer {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest();
}

export function encryptEvidenceBytes(
  plaintext: Uint8Array,
  encryptionKey: string = getEnv().MERCHANT_EVIDENCE_ENCRYPTION_KEY
): {
  ciphertext: Uint8Array;
  ivHex: string;
  authTagHex: string;
  ciphertextSha256: string;
} {
  const key = deriveAes256Key(encryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const ciphertextSha256 = crypto.createHash("sha256").update(encrypted).digest("hex");

  return {
    ciphertext: new Uint8Array(encrypted),
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
    ciphertextSha256,
  };
}

export function decryptEvidenceBytes(
  input: { ciphertext: Uint8Array; ivHex: string; authTagHex: string },
  encryptionKey: string = getEnv().MERCHANT_EVIDENCE_ENCRYPTION_KEY
): Uint8Array {
  const key = deriveAes256Key(encryptionKey);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(input.ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(input.authTagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(input.ciphertext),
    decipher.final(),
  ]);
  return new Uint8Array(decrypted);
}
