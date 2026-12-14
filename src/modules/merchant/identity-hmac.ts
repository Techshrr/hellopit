import crypto from "node:crypto";
import { getEnv } from "@/shared/env";
import { MerchantError } from "./errors";

export interface MerchantHmacKeyConfig {
  activeVersion: number;
  keysByVersion: Record<number, string>;
}

export function getDefaultMerchantHmacKeyConfig(): MerchantHmacKeyConfig {
  const env = getEnv();
  const keysByVersion: Record<number, string> = {
    1: env.MERCHANT_IDENTITY_HMAC_KEY_V1,
  };
  if (env.MERCHANT_IDENTITY_HMAC_KEY_V2) {
    keysByVersion[2] = env.MERCHANT_IDENTITY_HMAC_KEY_V2;
  }
  return {
    activeVersion: env.MERCHANT_IDENTITY_HMAC_KEY_VERSION,
    keysByVersion,
  };
}

/**
 * 7 要素自然人身份核验号规范化：
 * 1) NFKC Unicode 正规化；
 * 2) 去除空格、连字符、斜杠及分隔符号；
 * 3) ASCII 统一转大写；
 * 4) 拒绝过短或明显非法占位符。
 */
export function normalizeIdentityDocumentNumber(raw: string): string {
  const nfkc = raw.normalize("NFKC").trim();
  const collapsed = nfkc.replace(/[\s\-_.·/\\]+/g, "").toUpperCase();
  if (collapsed.length < 4 || collapsed.length > 64) {
    throw new MerchantError(
      "INVALID_IDENTITY_DOCUMENT",
      400,
      "证件号码格式长度不符合规范（须在 4 至 64 个字符之间）"
    );
  }
  return collapsed;
}

export function normalizeIdentityDocType(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!cleaned || cleaned.length > 32) {
    throw new MerchantError("INVALID_IDENTITY_DOCUMENT", 400, "证件类型无效");
  }
  return cleaned;
}

export function computeNaturalPersonHmacDigest(input: {
  countryCode: string;
  idType: string;
  idNumber: string;
  keyVersion: number;
  keySecret: string;
}): string {
  const country = input.countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    throw new MerchantError("INVALID_COUNTRY_CODE", 400, "证件签发国家/地区必须为 2 位 ISO 代码");
  }
  const docType = normalizeIdentityDocType(input.idType);
  const normalizedNum = normalizeIdentityDocumentNumber(input.idNumber);
  const canonicalTuple = `v1|${country}|${docType}|${normalizedNum}`;
  return crypto
    .createHmac("sha256", input.keySecret)
    .update(canonicalTuple, "utf8")
    .digest("hex");
}

/**
 * 生成当前活跃密钥版本的主写入摘要 + 所有历史已配置版本的候选对比摘要（支持无停机密钥轮换去重）。
 */
export function buildNaturalPersonFingerprintSet(
  input: {
    countryCode: string;
    idType: string;
    idNumber: string;
  },
  config: MerchantHmacKeyConfig = getDefaultMerchantHmacKeyConfig()
): {
  activeVersion: number;
  activeDigest: string;
  allCandidateDigests: string[];
} {
  const activeSecret = config.keysByVersion[config.activeVersion];
  if (!activeSecret) {
    throw new MerchantError(
      "HMAC_KEY_CONFIG_MISSING",
      500,
      `未配置版本 v${config.activeVersion} 的身份去重 HMAC 密钥`
    );
  }

  const activeDigest = computeNaturalPersonHmacDigest({
    countryCode: input.countryCode,
    idType: input.idType,
    idNumber: input.idNumber,
    keyVersion: config.activeVersion,
    keySecret: activeSecret,
  });

  const allSet = new Set<string>([activeDigest]);
  for (const [verStr, secret] of Object.entries(config.keysByVersion)) {
    const ver = Number(verStr);
    if (Number.isInteger(ver) && secret) {
      allSet.add(
        computeNaturalPersonHmacDigest({
          countryCode: input.countryCode,
          idType: input.idType,
          idNumber: input.idNumber,
          keyVersion: ver,
          keySecret: secret,
        })
      );
    }
  }

  return {
    activeVersion: config.activeVersion,
    activeDigest,
    allCandidateDigests: Array.from(allSet),
  };
}
