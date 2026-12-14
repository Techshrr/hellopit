import path from "node:path";
import {
  claimNextQueuedUpdateRun,
  ensureUpdateSettingsRow,
  findInterruptedUpdateRuns,
  setMaintenanceState,
  transitionUpdateRunState,
  verifySignedManifest,
  type SignedUpdateManifest,
  type UpdaterDeps,
} from "@/modules/updater";
import { systemClock } from "@/shared/clock";
import { getEnv } from "@/shared/env";
import { createLogger } from "@/shared/logger";
import type { UpdateExecutionDriver } from "./driver";

const logger = createLogger("updater-runner");

export interface RunnerExecutionOptions {
  updaterLockId?: string;
  fetchFn?: typeof fetch;
  extraTrustedKeys?: Readonly<Record<string, string>>;
  minDiskFreeMb?: number;
  backupDir?: string;
  artifactsDir?: string;
  /** 可选用于测试受控模拟重演时的版本覆写 */
  overrideCurrentVersion?: string;
}

export interface ProcessUpdateRunOutcome {
  processed: boolean;
  runPublicId?: string;
  finalStatus?: "succeeded" | "rolled_back" | "failed";
  errorMessage?: string;
}

/**
 * 启动自愈：检测因进程崩溃或服务器意外重启遗留在中间态的升级任务，
 * 自动恢复上一程序版本并关闭维护模式，防止全站被锁死在维护态。
 */
export async function recoverInterruptedUpdateRuns(
  deps: Pick<UpdaterDeps, "db" | "clock">,
  driver: UpdateExecutionDriver
): Promise<number> {
  const clock = deps.clock ?? systemClock;
  const interrupted = await findInterruptedUpdateRuns(deps.db);
  for (const run of interrupted) {
    const now = clock.now();
    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "rolling_back",
      appendLog: {
        step: "startup_recovery",
        status: "warn",
        detail: `检测到中断的更新任务（原状态 ${run.status}），正在自动回退至稳定版本 ${run.previousVersion}`,
      },
      clock,
    });

    const postSwitchStatuses = new Set(["switching", "migrating", "health_checking", "rolling_back"]);
    if (postSwitchStatuses.has(run.status)) {
      await driver.rollbackToPreviousVersion(run.previousVersion).catch((err) => {
        logger.error("Startup recovery rollback driver call failed", {
          runPublicId: run.publicId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }

    await setMaintenanceState(deps.db, {
      enabled: false,
      reason: "",
      runPublicId: null,
      clock,
    });

    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "rolled_back",
      finishedAt: now,
      errorMessage: `更新过程被中断（原阶段 ${run.status}），系统已自动恢复至 ${run.previousVersion}`,
      appendLog: {
        step: "recovery_completed",
        status: "ok",
        detail: `已恢复版本 ${run.previousVersion} 并关闭维护模式`,
      },
      clock,
    });
  }
  return interrupted.length;
}

/**
 * 隔离式 14 步在线更新原子状态机执行器。
 */
export async function processNextQueuedUpdateRun(
  deps: Pick<UpdaterDeps, "db" | "clock" | "extraTrustedKeys" | "fetchFn">,
  driver: UpdateExecutionDriver,
  options: RunnerExecutionOptions = {}
): Promise<ProcessUpdateRunOutcome> {
  const clock = deps.clock ?? systemClock;
  const env = getEnv();
  const minDiskMb = options.minDiskFreeMb ?? env.UPDATE_MIN_DISK_FREE_MB;
  const backupDir = options.backupDir ?? env.UPDATE_BACKUP_DIR;
  const artifactsDir = options.artifactsDir ?? env.UPDATE_ARTIFACTS_DIR;
  const lockId = options.updaterLockId ?? `updater-${process.pid}-${Date.now()}`;
  const extraTrustedKeys = options.extraTrustedKeys ?? deps.extraTrustedKeys;

  const run = await claimNextQueuedUpdateRun(deps.db, lockId, clock);
  if (!run) {
    return { processed: false };
  }

  let switchedProgram = false;
  let maintenanceEnabled = false;

  const failAndRecover = async (
    reason: string,
    stepName: string
  ): Promise<ProcessUpdateRunOutcome> => {
    const errText = reason.slice(0, 1000);
    await transitionUpdateRunState(deps.db, run.publicId, {
      status: switchedProgram ? "rolling_back" : "failed",
      errorMessage: errText,
      appendLog: {
        step: stepName,
        status: "error",
        detail: errText,
      },
      clock,
    });

    let finalStatus: "rolled_back" | "failed" = "failed";
    if (switchedProgram) {
      try {
        await driver.rollbackToPreviousVersion(run.previousVersion);
        finalStatus = "rolled_back";
        await transitionUpdateRunState(deps.db, run.publicId, {
          status: "rolled_back",
          appendLog: {
            step: "rollback_succeeded",
            status: "ok",
            detail: `已将 Web/Worker 回退至上一可用版本 ${run.previousVersion}（保留数据库、Redis 与对象存储数据）`,
          },
          clock,
        });
      } catch (rbErr) {
        finalStatus = "failed";
        const rbMsg = rbErr instanceof Error ? rbErr.message : String(rbErr);
        await transitionUpdateRunState(deps.db, run.publicId, {
          status: "failed",
          errorMessage: `${errText}；自动回滚遇到异常：${rbMsg}`,
          appendLog: {
            step: "rollback_failed",
            status: "error",
            detail: rbMsg,
          },
          clock,
        });
      }
    }

    if (maintenanceEnabled) {
      await setMaintenanceState(deps.db, {
        enabled: false,
        reason: "",
        runPublicId: null,
        clock,
      }).catch(() => undefined);
    }

    await transitionUpdateRunState(deps.db, run.publicId, {
      status: finalStatus,
      finishedAt: clock.now(),
      clock,
    });

    return {
      processed: true,
      runPublicId: run.publicId,
      finalStatus,
      errorMessage: errText,
    };
  };

  try {
    // Step 3-4: 独立重新加载设置并检查磁盘与清单验签
    const settings = await ensureUpdateSettingsRow(deps.db);
    const availableMb = await driver.checkDiskSpaceMb(artifactsDir);
    if (availableMb < minDiskMb) {
      return failAndRecover(
        `磁盘剩余空间不足：可用 ${availableMb} MB < 最小需求 ${minDiskMb} MB`,
        "disk_space_check"
      );
    }

    // Step 5-6: 再次独立验证 Ed25519 签名清单（防 DB 篡改与防降级）
    if (!settings.latestManifestJson) {
      return failAndRecover("更新配置中未包含有效清单", "manifest_check");
    }

    const verified = verifySignedManifest(settings.latestManifestJson, {
      currentVersion: options.overrideCurrentVersion ?? run.fromVersion,
      allowedChannel: run.channel === "preview" ? "preview" : "stable",
      extraTrustedKeys,
    });
    const manifest: SignedUpdateManifest = verified.manifest;
    if (manifest.version !== run.toVersion || verified.manifestSha256 !== run.manifestSha256) {
      return failAndRecover(
        "运行中检测到更新清单被更换或版本哈希不一致，已中止更新",
        "manifest_integrity_check"
      );
    }

    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "backing_up",
      signatureVerified: true,
      appendLog: {
        step: "preflight_and_manifest_verified",
        status: "ok",
        detail: `磁盘检查通过（${availableMb} MB 可用），Ed25519 签名与迁移兼容性验证通过`,
      },
      clock,
    });

    // Step 6: 执行真实数据库备份
    const backup = await driver.backupDatabaseAndConfig(run.publicId, backupDir);
    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "downloading",
      backupPath: backup.backupPath,
      appendLog: {
        step: "database_backup_completed",
        status: "ok",
        detail: `数据库备份完成：${backup.backupPath}（${backup.bytes} bytes）`,
      },
      clock,
    });

    // Step 7: 下载更新制品并校验 SHA-256
    const artifactFileName = `hellopit-${manifest.version}-${run.publicId}.tar.gz`;
    const destPath = path.join(artifactsDir, artifactFileName);
    const downloaded = await driver.downloadArtifact(manifest.artifactUrl, destPath);

    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "verifying",
      appendLog: {
        step: "artifact_downloaded",
        status: "ok",
        detail: `更新制品下载完成（${downloaded.bytes} bytes），正在核对 SHA-256`,
      },
      clock,
    });

    if (downloaded.sha256.toLowerCase() !== manifest.artifactSha256.toLowerCase()) {
      return failAndRecover(
        `更新制品 SHA-256 校验和不匹配：期望 ${manifest.artifactSha256}，实际 ${downloaded.sha256}`,
        "artifact_checksum_mismatch"
      );
    }

    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "maintenance",
      checksumVerified: true,
      appendLog: {
        step: "artifact_verified",
        status: "ok",
        detail: `SHA-256 校验通过（${downloaded.sha256}）`,
      },
      clock,
    });

    // Step 8: 进入受控维护模式
    await setMaintenanceState(deps.db, {
      enabled: true,
      reason: `系统正在由 ${run.fromVersion} 在线升级至 ${run.toVersion}`,
      runPublicId: run.publicId,
      actorAccountId: run.triggeredByAccountId,
      clock,
    });
    maintenanceEnabled = true;

    // Step 9: 切换 Web 与 Worker 程序版本（标记 switchedProgram = true）
    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "switching",
      appendLog: {
        step: "maintenance_entered",
        status: "ok",
        detail: "已开启受控维护模式，开始切换程序版本",
      },
      clock,
    });

    switchedProgram = true;
    await driver.switchProgramVersion({
      targetVersion: manifest.version,
      artifactPath: downloaded.artifactPath,
      dockerImage: manifest.dockerImage,
      dockerImageDigest: manifest.dockerImageDigest,
    });

    // Step 10: 执行两阶段幂等数据库迁移
    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "migrating",
      appendLog: {
        step: "program_version_switched",
        status: "ok",
        detail: `已切换至版本 ${manifest.version}，开始执行两阶段数据库迁移`,
      },
      clock,
    });
    await driver.runDatabaseMigrations(manifest.version);

    // Step 11: 重启 Web 与 Worker 服务
    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "health_checking",
      appendLog: {
        step: "database_migrated",
        status: "ok",
        detail: "两阶段数据库迁移完成，正在重启 Web 与 Worker 服务",
      },
      clock,
    });
    await driver.restartServices(manifest.version);

    // Step 12: 验收服务健康探针与关键核心接口
    await driver.verifyHealthAndCoreEndpoints(manifest.version);

    // Step 13-14: 关闭维护模式并完成审计态切换
    await setMaintenanceState(deps.db, {
      enabled: false,
      reason: "",
      runPublicId: null,
      clock,
    });
    maintenanceEnabled = false;

    await transitionUpdateRunState(deps.db, run.publicId, {
      status: "succeeded",
      finishedAt: clock.now(),
      appendLog: {
        step: "upgrade_succeeded",
        status: "ok",
        detail: `成功从 ${run.fromVersion} 升级至 ${manifest.version}，健康检查通过并已恢复正常访问`,
      },
      clock,
    });

    return {
      processed: true,
      runPublicId: run.publicId,
      finalStatus: "succeeded",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return failAndRecover(msg, "execution_exception");
  }
}
