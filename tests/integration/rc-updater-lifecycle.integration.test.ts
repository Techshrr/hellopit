import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkForUpdates,
  getMaintenanceState,
  getUpdateOverview,
  requestSystemUpdate,
  serializeManifestForSigning,
  sha256Hex,
  updateChannelSettings,
  type SignedUpdateManifest,
  type UnsignedUpdateManifest,
} from "@/modules/updater";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { type UpdateExecutionDriver } from "../../src/updater/driver";
import {
  processNextQueuedUpdateRun,
  recoverInterruptedUpdateRuns,
} from "../../src/updater/runner";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function createSignedPayload(
  privateKeyPem: string,
  artifactBytes: Buffer,
  overrides: Partial<UnsignedUpdateManifest> = {}
): SignedUpdateManifest {
  const unsigned: UnsignedUpdateManifest = {
    version: "2.0.1",
    channel: "stable",
    releaseDate: "2026-12-15T01:00:00Z",
    releaseNotes: "2.0.1 安全稳定升级包",
    minimumSupportedVersion: "2.0.0",
    supportedUpgradePaths: ["2.0.0"],
    requiredDatabaseVersion: 34,
    migrationInfo: {
      hasSchemaChanges: false,
      expandContractOnly: true,
      notes: "Expand-Contract compatible",
    },
    dockerImage: "ghcr.io/techshrr/hellopit:2.0.1",
    dockerImageDigest: `sha256:${sha256Hex(artifactBytes)}`,
    artifactUrl: "https://releases.hellopit.invalid/hellopit-2.0.1.tar.gz",
    artifactSha256: sha256Hex(artifactBytes),
    securitySeverity: "moderate",
    compatibility: {
      postgresMinMajor: 17,
      redisMinMajor: 7,
      breakingChanges: [],
    },
    sequence: 201,
    keyId: "rc-test-key",
    ...overrides,
  };
  const canonical = serializeManifestForSigning(unsigned);
  const sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKeyPem).toString("base64");
  return { ...unsigned, signature: sig };
}

class SimulatedUpdateDriver implements UpdateExecutionDriver {
  currentRunningVersion = "2.0.0";
  migrationRuns = 0;
  rollbackCalls: string[] = [];
  failAtStep:
    | "disk"
    | "download"
    | "checksum"
    | "switch"
    | "migrate"
    | "restart"
    | "health"
    | null = null;
  readonly artifactPayload: Buffer;

  constructor(artifactPayload: Buffer) {
    this.artifactPayload = artifactPayload;
  }

  async checkDiskSpaceMb(): Promise<number> {
    if (this.failAtStep === "disk") return 64;
    return 8192;
  }

  async backupDatabaseAndConfig(runPublicId: string, backupDir: string) {
    await fs.mkdir(backupDir, { recursive: true });
    const backupPath = path.join(backupDir, `backup_${runPublicId}.dump`);
    await fs.writeFile(backupPath, "PGDMP_SYNTHETIC_VERIFIED_SNAPSHOT", "utf8");
    return { backupPath, bytes: 33 };
  }

  async downloadArtifact(_url: string, destPath: string) {
    if (this.failAtStep === "download") {
      throw new Error("Simulated network timeout during artifact download");
    }
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    const bytesToWrite =
      this.failAtStep === "checksum" ? Buffer.from("CORRUPTED_BINARY_PAYLOAD") : this.artifactPayload;
    await fs.writeFile(destPath, bytesToWrite);
    return {
      artifactPath: destPath,
      sha256: sha256Hex(bytesToWrite),
      bytes: bytesToWrite.byteLength,
    };
  }

  async switchProgramVersion(params: { targetVersion: string }) {
    if (this.failAtStep === "switch") {
      throw new Error("Simulated container image load failure");
    }
    this.currentRunningVersion = params.targetVersion;
  }

  async runDatabaseMigrations() {
    if (this.failAtStep === "migrate") {
      throw new Error("Simulated SQLSTATE 55P03 lock_timeout during database migration");
    }
    this.migrationRuns += 1;
  }

  async restartServices() {
    if (this.failAtStep === "restart") {
      throw new Error("Simulated Worker container exited immediately with code 1");
    }
  }

  async verifyHealthAndCoreEndpoints() {
    if (this.failAtStep === "health") {
      throw new Error("Simulated /api/health returned 503 after restart");
    }
  }

  async rollbackToPreviousVersion(previousVersion: string) {
    this.rollbackCalls.push(previousVersion);
    this.currentRunningVersion = previousVersion;
  }
}

describe("RC 隔离式在线更新中心全链路（2.0.0 -> 2.0.1）与 12 类故障/并发/恢复集成测试", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_rc_upd_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  const pool = new Pool({ connectionString: scratchDbUrl });
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  let tmpWorkDir = "";
  let adminAccountId = 0;

  beforeAll(async () => {
    tmpWorkDir = await fs.mkdtemp(path.join(os.tmpdir(), "hp-rc-upd-"));
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    await runMigrationsWithLock(pool);

    // 写入典型存量业务数据（用户、频道、帖子、回复、设置），用于核验升级前后数据零丢失
    const accRes = await pool.query<{ id: number }>(
      `INSERT INTO accounts (public_id, username, username_lower, email, email_lower, role, trust_level, is_bootstrap_admin, email_verified_at)
       VALUES ('admu00000001', 'upd_admin', 'upd_admin', 'upd_admin@example.com', 'upd_admin@example.com', 'admin', 7, true, now())
       RETURNING id`
    );
    adminAccountId = accRes.rows[0]!.id;

    const tabRes = await pool.query<{ id: number }>(
      `INSERT INTO tabs (slug, name, sort_order) VALUES ('rc-tab', 'RC 频道', 1) RETURNING id`
    );
    const nodeRes = await pool.query<{ id: number }>(
      `INSERT INTO nodes (tab_id, slug, name, is_trade_enabled, sort_order) VALUES ($1, 'rc-node', 'RC 节点', true, 1) RETURNING id`,
      [tabRes.rows[0]!.id]
    );
    const topicRes = await pool.query<{ id: number }>(
      `INSERT INTO topics (public_id, node_id, author_account_id, title, body_markdown, body_html)
       VALUES ('toprc0000001', $1, $2, '存量重要帖子', '保留原文', '<p>保留原文</p>') RETURNING id`,
      [nodeRes.rows[0]!.id, adminAccountId]
    );
    await pool.query(
      `INSERT INTO replies (public_id, topic_id, floor, author_account_id, body_markdown, body_html)
       VALUES ('reprc0000001', $1, 1, $2, '存量一楼回复', '<p>存量一楼回复</p>')`,
      [topicRes.rows[0]!.id, adminAccountId]
    );
    await pool.query(
      `INSERT INTO system_configs (key, value, description) VALUES ('rc.preserved_setting', '{"keep":true}'::jsonb, 'retain across upgrades')`
    );
  });

  afterAll(async () => {
    delete process.env.HELLOPIT_APP_VERSION;
    await fs.rm(tmpWorkDir, { recursive: true, force: true }).catch(() => undefined);
    await redis.quit().catch(() => redis.disconnect());
    await pool.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  it("覆盖 2.0.0 -> 2.0.1 完整成功升级、重复触发并发锁及全部故障自动恢复（零业务数据损坏）", async () => {
    const prevVersion = process.env.HELLOPIT_APP_VERSION;
    process.env.HELLOPIT_APP_VERSION = "2.0.0";
    const extraTrustedKeys = { "rc-test-key": publicKey };
    const artifact = Buffer.from("REAL_SIGNED_ARTIFACT_TARBALL_2_0_1");
    const manifest201 = createSignedPayload(privateKey, artifact, { sequence: 201 });

    try {
      // 1. 测试检测失败时（网络 503）：指数退避记录错误但不影响主站
      await updateChannelSettings(db, {
        channel: "stable",
        autoCheckEnabled: true,
        manifestUrl: "https://updates.hellopit.invalid/manifest.json",
        actorAccountId: adminAccountId,
      });
      const failedCheck = await checkForUpdates(
        {
          db,
          extraTrustedKeys,
          fetchFn: async () => new Response("Service Unavailable", { status: 503 }),
        },
        { trigger: "manual", actorAccountId: adminAccountId }
      );
      expect(failedCheck.status).toBe("error");
      expect(failedCheck.overview.settings.consecutiveFailures).toBe(1);
      expect(failedCheck.overview.settings.nextRetryAt).not.toBeNull();

      // 2. 检测到篡改签名清单：立即拦截并拒绝缓存
      const badManifest = { ...manifest201, releaseNotes: "HACKED_PAYLOAD" };
      const badCheck = await checkForUpdates(
        {
          db,
          extraTrustedKeys,
          fetchFn: async () =>
            new Response(JSON.stringify(badManifest), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
        },
        { trigger: "manual", actorAccountId: adminAccountId }
      );
      expect(badCheck.status).toBe("error");
      expect(badCheck.error).toMatch(/Ed25519/);

      // 3. 正确拉取 2.0.1 官方签名清单
      const okCheck = await checkForUpdates(
        {
          db,
          extraTrustedKeys,
          fetchFn: async () =>
            new Response(JSON.stringify(manifest201), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
        },
        { trigger: "manual", actorAccountId: adminAccountId }
      );
      expect(okCheck.status).toBe("update_available");
      expect(okCheck.overview.hasUpdateAvailable).toBe(true);
      expect(okCheck.overview.signatureValidForCachedManifest).toBe(true);

      // 4. 故障矩阵演练：下载失败 / 校验和不匹配 / 迁移失败 / Web&Worker启动失败 / 健康检查失败 -> 均自动恢复且不删数据
      const failureModes: Array<{
        step: "download" | "checksum" | "migrate" | "restart" | "health";
        expectedFinalStatus: "failed" | "rolled_back";
        expectRollbackCall: boolean;
      }> = [
        { step: "download", expectedFinalStatus: "failed", expectRollbackCall: false },
        { step: "checksum", expectedFinalStatus: "failed", expectRollbackCall: false },
        { step: "migrate", expectedFinalStatus: "rolled_back", expectRollbackCall: true },
        { step: "restart", expectedFinalStatus: "rolled_back", expectRollbackCall: true },
        { step: "health", expectedFinalStatus: "rolled_back", expectRollbackCall: true },
      ];

      for (const mode of failureModes) {
        const queued = await requestSystemUpdate(
          { db, redis, extraTrustedKeys },
          { actorAccountId: adminAccountId, targetVersion: "2.0.1", reason: `故障测试:${mode.step}` }
        );
        expect(queued.status).toBe("queued");

        // 并发防重：进行中时再次点击或第二位管理员触发均抛 409 UPDATE_ALREADY_IN_PROGRESS
        await expect(
          requestSystemUpdate(
            { db, redis, extraTrustedKeys },
            { actorAccountId: adminAccountId, targetVersion: "2.0.1", reason: "并发重复触发" }
          )
        ).rejects.toThrow(/已有正在执行或排队/);

        const driver = new SimulatedUpdateDriver(artifact);
        driver.failAtStep = mode.step;
        const outcome = await processNextQueuedUpdateRun(
          { db, extraTrustedKeys },
          driver,
          {
            backupDir: path.join(tmpWorkDir, "backups"),
            artifactsDir: path.join(tmpWorkDir, "artifacts"),
            minDiskFreeMb: 128,
          }
        );
        expect(outcome.processed).toBe(true);
        expect(outcome.finalStatus).toBe(mode.expectedFinalStatus);
        expect(driver.rollbackCalls.length > 0).toBe(mode.expectRollbackCall);
        expect(driver.currentRunningVersion).toBe("2.0.0");
        // 维护模式必须已自动解除
        expect((await getMaintenanceState(db)).enabled).toBe(false);
      }

      // 5. 模拟进程中断/服务器意外重启：插入一条滞留 switching 状态任务并启动恢复
      await pool.query(
        `INSERT INTO system_update_runs
         (public_id, from_version, to_version, channel, status, manifest_version, manifest_sequence, manifest_sha256, artifact_sha256, previous_version, triggered_by_account_id)
         VALUES ('updint000001', '2.0.0', '2.0.1', 'stable', 'switching', '2.0.1', 201, $1, $2, '2.0.0', $3)`,
        [sha256Hex("m"), sha256Hex(artifact), adminAccountId]
      );
      await pool.query(
        `INSERT INTO system_maintenance_state (id, enabled, reason, run_public_id)
         VALUES (1, true, 'interrupted', 'updint000001')
         ON CONFLICT (id) DO UPDATE SET enabled = true, reason = 'interrupted', run_public_id = 'updint000001'`
      );
      const recoveryDriver = new SimulatedUpdateDriver(artifact);
      const recovered = await recoverInterruptedUpdateRuns({ db }, recoveryDriver);
      expect(recovered).toBe(1);
      expect(recoveryDriver.rollbackCalls).toEqual(["2.0.0"]);
      expect((await getMaintenanceState(db)).enabled).toBe(false);

      // 6. 正式成功升级 2.0.0 -> 2.0.1！
      await requestSystemUpdate(
        { db, redis, extraTrustedKeys },
        { actorAccountId: adminAccountId, targetVersion: "2.0.1", reason: "正式执行 2.0.1 升级" }
      );
      const okDriver = new SimulatedUpdateDriver(artifact);
      const okOutcome = await processNextQueuedUpdateRun(
        { db, extraTrustedKeys },
        okDriver,
        {
          backupDir: path.join(tmpWorkDir, "backups"),
          artifactsDir: path.join(tmpWorkDir, "artifacts"),
          minDiskFreeMb: 128,
        }
      );
      expect(okOutcome.processed).toBe(true);
      expect(okOutcome.finalStatus).toBe("succeeded");
      expect(okDriver.currentRunningVersion).toBe("2.0.1");
      expect(okDriver.migrationRuns).toBe(1);

      // 验证再次幂等执行已完成的迁移不会重复报错且不会破坏数据
      const rerunMig = await runMigrationsWithLock(pool);
      expect(rerunMig.onlineOutcomes.every((o) => o.action === "skipped_already_applied")).toBe(true);

      // 验证全部存量业务数据（账户、帖子、回复、系统配置）100% 保留
      const verifyData = await pool.query<{
        acct_cnt: string;
        topic_cnt: string;
        reply_cnt: string;
        cfg_cnt: string;
      }>(`SELECT
        (SELECT count(*) FROM accounts WHERE public_id = 'admu00000001') AS acct_cnt,
        (SELECT count(*) FROM topics WHERE public_id = 'toprc0000001') AS topic_cnt,
        (SELECT count(*) FROM replies WHERE public_id = 'reprc0000001') AS reply_cnt,
        (SELECT count(*) FROM system_configs WHERE key = 'rc.preserved_setting') AS cfg_cnt`);
      expect(verifyData.rows[0]).toEqual({
        acct_cnt: "1",
        topic_cnt: "1",
        reply_cnt: "1",
        cfg_cnt: "1",
      });

      const finalOverview = await getUpdateOverview(db, { extraTrustedKeys });
      expect(finalOverview.lastSuccessfulBackup?.backupPath).toContain("backup_");
      expect(finalOverview.recentRuns[0]?.checksumVerified).toBe(true);
      expect(finalOverview.recentRuns[0]?.signatureVerified).toBe(true);
    } finally {
      if (prevVersion === undefined) delete process.env.HELLOPIT_APP_VERSION;
      else process.env.HELLOPIT_APP_VERSION = prevVersion;
    }
  });
});
