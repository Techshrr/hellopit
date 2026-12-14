import crypto from "node:crypto";
import { z } from "zod";
import { getEnv } from "@/shared/env";
import { UpdaterError } from "./errors";

export const UPDATE_CHECK_JOB_NAME = "updater.check_manifest" as const;

// 系统内置官方发布公钥（Ed25519 SPKI PEM；生产可随版本发布升级公钥环，绝不含任何私钥）。
// 若部署私有验证环境或执行 RC 实机签发测试，可通过只读环境变量 UPDATE_TRUSTED_PUBLIC_KEY_PEM 追加临时公钥。
export const BUILTIN_TRUSTED_UPDATE_PUBLIC_KEYS: Readonly<Record<string, string>> = {
  "official-ed25519-v1": [
    "-----BEGIN PUBLIC KEY-----",
    "MCowBQYDK2VwAyEAguMo1UpiVPBBFW1Y4JM9mAia+PJvPH4jpEVBBBstmro=",
    "-----END PUBLIC KEY-----",
  ].join("\n"),
};

export const signedUpdateManifestSchema = z.object({
  version: z.string().trim().min(1).max(64),
  channel: z.enum(["stable", "preview"]),
  releaseDate: z.string().trim().min(4).max(64),
  releaseNotes: z.string().trim().min(1).max(20_000),
  minimumSupportedVersion: z.string().trim().min(1).max(64),
  supportedUpgradePaths: z.array(z.string().trim().min(1).max(64)).min(1).max(64),
  requiredDatabaseVersion: z.number().int().nonnegative(),
  migrationInfo: z.object({
    hasSchemaChanges: z.boolean(),
    expandContractOnly: z.boolean(),
    notes: z.string().max(4000),
  }),
  dockerImage: z.string().trim().min(1).max(255),
  dockerImageDigest: z
    .string()
    .regex(/^sha256:[a-f0-9]{64}$/i, "Docker 镜像 Digest 必须为标准 sha256 格式"),
  artifactUrl: z.string().url().max(1024),
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/i, "制品 SHA-256 必须为 64 位十六进制"),
  securitySeverity: z.enum(["none", "low", "moderate", "high", "critical"]),
  compatibility: z.object({
    postgresMinMajor: z.number().int().min(14).max(30),
    redisMinMajor: z.number().int().min(6).max(20),
    breakingChanges: z.array(z.string().max(500)).max(50),
  }),
  sequence: z.number().int().nonnegative(),
  keyId: z.string().trim().min(1).max(64),
  signature: z.string().trim().min(16).max(512),
});

export type SignedUpdateManifest = z.infer<typeof signedUpdateManifestSchema>;
export type UnsignedUpdateManifest = Omit<SignedUpdateManifest, "signature">;

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

const SEMVER_REGEX =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(raw: string): ParsedSemver | null {
  const m = SEMVER_REGEX.exec(raw.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ?? null,
  };
}

/**
 * 语义化版本比较：a > b 返回 1，a < b 返回 -1，相等返回 0。
 * 注：遵循 SemVer 2.0 规则，同主次修订号下正式版 > 预发布版（2.0.0 > 2.0.0-rc.1）。
 */
export function compareSemver(aRaw: string, bRaw: string): number {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) {
    throw new UpdaterError("INVALID_VERSION", 400, `非法的语义化版本号：${aRaw} / ${bRaw}`);
  }
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return a.prerelease.localeCompare(b.prerelease, "en") > 0 ? 1 : -1;
}

export function normalizeCanonicalJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeCanonicalJsonValue(item));
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = normalizeCanonicalJsonValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function serializeManifestForSigning(manifestWithoutSignature: UnsignedUpdateManifest): string {
  return JSON.stringify(normalizeCanonicalJsonValue(manifestWithoutSignature));
}

export function sha256Hex(content: string | Buffer): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

export function resolveTrustedPublicKeys(
  extraKeys?: Readonly<Record<string, string>>
): Record<string, string> {
  const keys: Record<string, string> = { ...BUILTIN_TRUSTED_UPDATE_PUBLIC_KEYS };
  const env = getEnv();
  if (env.UPDATE_TRUSTED_PUBLIC_KEY_PEM) {
    const rawPem = env.UPDATE_TRUSTED_PUBLIC_KEY_PEM.replace(/\\n/g, "\n").trim();
    if (rawPem) {
      keys[env.UPDATE_TRUSTED_KEY_ID] = rawPem;
    }
  }
  if (extraKeys) {
    Object.assign(keys, extraKeys);
  }
  return keys;
}

export function verifySignedManifest(
  rawPayload: unknown,
  options: {
    currentVersion: string;
    allowedChannel: "stable" | "preview";
    minAcceptedSequence?: number;
    extraTrustedKeys?: Readonly<Record<string, string>>;
  }
): {
  manifest: SignedUpdateManifest;
  manifestSha256: string;
  isUpgradeAvailable: boolean;
} {
  const parsed = signedUpdateManifestSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new UpdaterError(
      "INVALID_MANIFEST_SCHEMA",
      400,
      `更新清单格式不合法：${parsed.error.issues[0]?.message ?? "校验失败"}`
    );
  }

  const manifest = parsed.data;
  const trustedKeys = resolveTrustedPublicKeys(options.extraTrustedKeys);
  const publicKeyPem = trustedKeys[manifest.keyId];
  if (!publicKeyPem) {
    throw new UpdaterError(
      "UNTRUSTED_MANIFEST_KEY",
      403,
      `未受信任的清单签名密钥标识：${manifest.keyId}`
    );
  }

  const { signature, ...unsignedPart } = manifest;
  const canonicalPayload = serializeManifestForSigning(unsignedPart);

  let signatureValid = false;
  try {
    signatureValid = crypto.verify(
      null,
      Buffer.from(canonicalPayload, "utf8"),
      publicKeyPem,
      Buffer.from(signature, "base64")
    );
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    throw new UpdaterError(
      "MANIFEST_SIGNATURE_INVALID",
      403,
      "官方更新清单 Ed25519 数字签名校验失败，已拒绝任何下载或安装动作"
    );
  }

  // Preview 通道未开启时禁止接受 preview 清单
  if (options.allowedChannel === "stable" && manifest.channel === "preview") {
    throw new UpdaterError(
      "PREVIEW_CHANNEL_DISABLED",
      403,
      "当前处于 Stable 稳定通道，禁止安装 Preview 测试版本"
    );
  }

  // 防重放校验（清单序号不得低于本地已见或已安装最新序号）
  if (
    typeof options.minAcceptedSequence === "number" &&
    manifest.sequence < options.minAcceptedSequence
  ) {
    throw new UpdaterError(
      "MANIFEST_REPLAY_REJECTED",
      409,
      `检测到旧序号更新清单（sequence=${manifest.sequence} < ${options.minAcceptedSequence}），已拦截重放/回退攻击`
    );
  }

  // 防降级校验
  const cmp = compareSemver(manifest.version, options.currentVersion);
  if (cmp < 0) {
    throw new UpdaterError(
      "DOWNGRADE_NOT_ALLOWED",
      409,
      `禁止将系统从 ${options.currentVersion} 降级至旧版本 ${manifest.version}`
    );
  }

  // 检查最小支持起点版本与受支持升级路径
  if (compareSemver(options.currentVersion, manifest.minimumSupportedVersion) < 0) {
    throw new UpdaterError(
      "VERSION_BELOW_MINIMUM_SUPPORTED",
      409,
      `当前版本 ${options.currentVersion} 低于目标版本要求的最低支持基线 ${manifest.minimumSupportedVersion}`
    );
  }

  if (
    cmp > 0 &&
    !manifest.supportedUpgradePaths.includes("*") &&
    !manifest.supportedUpgradePaths.includes(options.currentVersion)
  ) {
    throw new UpdaterError(
      "UNSUPPORTED_UPGRADE_PATH",
      409,
      `当前版本 ${options.currentVersion} 不在目标版本 ${manifest.version} 的受支持升级路径中`
    );
  }

  // 禁止非 Expand-Contract 架构破坏性更新清单通过在线更新
  if (!manifest.migrationInfo.expandContractOnly) {
    throw new UpdaterError(
      "NON_EXPAND_CONTRACT_MIGRATION",
      409,
      "目标版本迁移未标记为前向兼容 Expand-Contract 策略，禁止直接在线升级"
    );
  }

  return {
    manifest,
    manifestSha256: sha256Hex(canonicalPayload),
    isUpgradeAvailable: cmp > 0,
  };
}
