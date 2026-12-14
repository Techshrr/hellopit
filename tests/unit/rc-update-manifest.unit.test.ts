import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  compareSemver,
  serializeManifestForSigning,
  sha256Hex,
  verifySignedManifest,
  type SignedUpdateManifest,
  type UnsignedUpdateManifest,
} from "@/modules/updater";

function generateTestEd25519Pair() {
  return crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

function buildSignedManifest(
  privateKeyPem: string,
  overrides: Partial<UnsignedUpdateManifest> = {}
): SignedUpdateManifest {
  const unsigned: UnsignedUpdateManifest = {
    version: "2.0.1",
    channel: "stable",
    releaseDate: "2026-12-15T00:00:00Z",
    releaseNotes: "安全补丁与稳定修复",
    minimumSupportedVersion: "2.0.0-rc.1",
    supportedUpgradePaths: ["2.0.0-rc.1", "2.0.0"],
    requiredDatabaseVersion: 34,
    migrationInfo: {
      hasSchemaChanges: false,
      expandContractOnly: true,
      notes: "Zero-downtime Expand-Contract compatible",
    },
    dockerImage: "ghcr.io/techshrr/hellopit:2.0.1",
    dockerImageDigest: `sha256:${"a".repeat(64)}`,
    artifactUrl: "https://releases.hellopit.invalid/v2.0.1/hellopit-2.0.1.tar.gz",
    artifactSha256: "b".repeat(64),
    securitySeverity: "moderate",
    compatibility: {
      postgresMinMajor: 17,
      redisMinMajor: 7,
      breakingChanges: [],
    },
    sequence: 10,
    keyId: "test-key-v1",
    ...overrides,
  };
  const canonical = serializeManifestForSigning(unsigned);
  const sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKeyPem).toString("base64");
  return { ...unsigned, signature: sig };
}

describe("RC 在线更新中心 Ed25519 签名清单与防攻击校验单元测试", () => {
  it("应正确对比语义化版本并遵循正式版 > 预发布版规则", () => {
    expect(compareSemver("2.0.0", "2.0.0-rc.1")).toBe(1);
    expect(compareSemver("2.0.1", "2.0.0")).toBe(1);
    expect(compareSemver("2.0.0", "2.0.1")).toBe(-1);
    expect(compareSemver("2.0.1", "2.0.1")).toBe(0);
  });

  it("合法签名清单通过验签并正确计算 Canonical SHA-256", () => {
    const { publicKey, privateKey } = generateTestEd25519Pair();
    const manifest = buildSignedManifest(privateKey);
    const verified = verifySignedManifest(manifest, {
      currentVersion: "2.0.0-rc.1",
      allowedChannel: "stable",
      minAcceptedSequence: 1,
      extraTrustedKeys: { "test-key-v1": publicKey },
    });

    expect(verified.isUpgradeAvailable).toBe(true);
    expect(verified.manifest.version).toBe("2.0.1");
    expect(verified.manifestSha256).toHaveLength(64);
    const { signature: _sig, ...unsigned } = manifest;
    void _sig;
    expect(verified.manifestSha256).toBe(sha256Hex(serializeManifestForSigning(unsigned)));
  });

  it("应拦截篡改内容、未信任 KeyId、降级、重放、未授权通道及非 Expand-Contract 迁移", () => {
    const { publicKey, privateKey } = generateTestEd25519Pair();
    const trusted = { "test-key-v1": publicKey };

    // 1. 篡改任意字段立即拒签
    const tampered = buildSignedManifest(privateKey);
    tampered.artifactSha256 = "c".repeat(64);
    expect(() =>
      verifySignedManifest(tampered, {
        currentVersion: "2.0.0",
        allowedChannel: "stable",
        extraTrustedKeys: trusted,
      })
    ).toThrow(/Ed25519 数字签名校验失败/);

    // 2. 未知 keyId 拒绝
    const unknownKey = buildSignedManifest(privateKey, { keyId: "attacker-key" });
    expect(() =>
      verifySignedManifest(unknownKey, {
        currentVersion: "2.0.0",
        allowedChannel: "stable",
        extraTrustedKeys: trusted,
      })
    ).toThrow(/未受信任/);

    // 3. 禁止降级
    const downgrade = buildSignedManifest(privateKey, { version: "1.9.9" });
    expect(() =>
      verifySignedManifest(downgrade, {
        currentVersion: "2.0.0",
        allowedChannel: "stable",
        extraTrustedKeys: trusted,
      })
    ).toThrow(/降级/);

    // 4. 防清单序号重放
    const replay = buildSignedManifest(privateKey, { sequence: 5 });
    expect(() =>
      verifySignedManifest(replay, {
        currentVersion: "2.0.0",
        allowedChannel: "stable",
        minAcceptedSequence: 8,
        extraTrustedKeys: trusted,
      })
    ).toThrow(/重放/);

    // 5. Stable 通道禁止安装 Preview 清单
    const previewManifest = buildSignedManifest(privateKey, { channel: "preview" });
    expect(() =>
      verifySignedManifest(previewManifest, {
        currentVersion: "2.0.0",
        allowedChannel: "stable",
        extraTrustedKeys: trusted,
      })
    ).toThrow(/Stable 稳定通道/);

    // 6. 非 Expand-Contract 迁移除外拦截
    const breakingMig = buildSignedManifest(privateKey, {
      migrationInfo: {
        hasSchemaChanges: true,
        expandContractOnly: false,
        notes: "drops table",
      },
    });
    expect(() =>
      verifySignedManifest(breakingMig, {
        currentVersion: "2.0.0",
        allowedChannel: "stable",
        extraTrustedKeys: trusted,
      })
    ).toThrow(/Expand-Contract/);

    // 7. 升级路径不支持拒绝
    const badPath = buildSignedManifest(privateKey, { supportedUpgradePaths: ["2.0.0"] });
    expect(() =>
      verifySignedManifest(badPath, {
        currentVersion: "2.0.0-rc.1",
        allowedChannel: "stable",
        extraTrustedKeys: trusted,
      })
    ).toThrow(/升级路径/);
  });
});
