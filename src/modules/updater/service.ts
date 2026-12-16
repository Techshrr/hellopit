import fs from "node:fs/promises";
import os from "node:os";
import net from "node:net";
import { desc, eq, notInArray, sql } from "drizzle-orm";
import { systemClock } from "@/shared/clock";
import { checkDatabaseHealth, type Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { createLogger } from "@/shared/logger";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { privateAdminChannel, publishRealtimeEvent } from "@/shared/realtime";
import { checkRedisHealth } from "@/shared/redis";
import { getAppVersion } from "@/shared/version";
import { UpdaterError } from "./errors";
import {
  compareSemver,
  signedUpdateManifestSchema,
  verifySignedManifest,
  type SignedUpdateManifest,
} from "./manifest";
import {
  systemMaintenanceState,
  systemUpdateRuns,
  systemUpdateSettings,
  type SystemMaintenanceStateRow,
  type SystemUpdateRunRow,
  type SystemUpdateSettingsRow,
  type UpdateChannel,
  type UpdateRunStatus,
} from "./schema";
import type { UpdaterDeps } from "./runtime";

const logger = createLogger("updater-service");

const ACTIVE_UPDATE_STATUSES_TERMINAL: UpdateRunStatus[] = [
  "succeeded",
  "rolled_back",
  "failed",
];

export interface UpdateOverview {
  currentVersion: string;
  settings: {
    channel: UpdateChannel;
    manifestUrl: string;
    autoCheckEnabled: boolean;
    checkIntervalHours: number;
    lastCheckedAt: string | null;
    lastCheckStatus: string;
    lastCheckError: string;
    consecutiveFailures: number;
    nextRetryAt: string | null;
  };
  latestManifest: Omit<SignedUpdateManifest, "signature"> | null;
  hasUpdateAvailable: boolean;
  signatureValidForCachedManifest: boolean;
  maintenanceState: {
    enabled: boolean;
    reason: string;
    runPublicId: string | null;
    updatedAt: string;
  };
  recentRuns: UpdateRunSummaryView[];
  lastSuccessfulBackup: {
    runPublicId: string;
    backupPath: string;
    at: string;
  } | null;
}

export interface UpdateRunSummaryView {
  publicId: string;
  fromVersion: string;
  toVersion: string;
  channel: string;
  status: string;
  manifestVersion: string;
  manifestSha256: string;
  artifactSha256: string;
  signatureVerified: boolean;
  checksumVerified: boolean;
  backupPath: string;
  previousVersion: string;
  stepLogs: Array<{ step: string; status: string; detail: string; at: string }>;
  errorMessage: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface UpdatePreflightReport {
  passed: boolean;
  currentVersion: string;
  targetVersion: string | null;
  checks: {
    manifestValid: { ok: boolean; detail: string };
    diskSpaceOk: { ok: boolean; availableMb: number; requiredMb: number; detail: string };
    postgresOk: { ok: boolean; detail: string };
    redisOk: { ok: boolean; detail: string };
    noActiveRun: { ok: boolean; detail: string };
    migrationExpandContractOk: { ok: boolean; detail: string };
  };
}

function isPrivateOrLoopbackHost(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    clean === "localhost" ||
    clean.endsWith(".localhost") ||
    clean.endsWith(".local") ||
    clean === "0.0.0.0" ||
    clean === "metadata.google.internal" ||
    clean === "::1" ||
    clean === "::" ||
    clean.startsWith("127.") ||
    clean.startsWith("10.") ||
    clean.startsWith("192.168.") ||
    clean.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(clean)
  ) {
    return true;
  }
  if (net.isIPv6(clean)) {
    return (
      clean === "::1" ||
      clean.startsWith("fe80:") ||
      clean.startsWith("fc") ||
      clean.startsWith("fd") ||
      clean.startsWith("::ffff:127.") ||
      clean.startsWith("::ffff:10.") ||
      clean.startsWith("::ffff:169.254.") ||
      clean.startsWith("::ffff:192.168.")
    );
  }
  return false;
}

function isAllowedManifestUrl(
  rawUrl: string,
  options: { allowTrustedLoopbackHttp?: boolean } = {}
): boolean {
  if (!rawUrl) return true;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === "https:") {
    return !isPrivateOrLoopbackHost(host);
  }
  // 仅允许运维通过只读服务器环境变量 UPDATE_MANIFEST_URL 显式指定的本地环回 HTTP（禁止通过 Web/Admin API 注入任何环回/内网地址，防止 SSRF）
  if (
    options.allowTrustedLoopbackHttp &&
    parsed.protocol === "http:" &&
    (host === "127.0.0.1" || host === "localhost")
  ) {
    return true;
  }
  return false;
}

function toRunView(row: SystemUpdateRunRow): UpdateRunSummaryView {
  return {
    publicId: row.publicId,
    fromVersion: row.fromVersion,
    toVersion: row.toVersion,
    channel: row.channel,
    status: row.status,
    manifestVersion: row.manifestVersion,
    manifestSha256: row.manifestSha256,
    artifactSha256: row.artifactSha256,
    signatureVerified: row.signatureVerified,
    checksumVerified: row.checksumVerified,
    backupPath: row.backupPath,
    previousVersion: row.previousVersion,
    stepLogs: Array.isArray(row.stepLogsJson) ? row.stepLogsJson : [],
    errorMessage: row.errorMessage,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function ensureUpdateSettingsRow(db: Database): Promise<SystemUpdateSettingsRow> {
  const existing = await db
    .select()
    .from(systemUpdateSettings)
    .where(eq(systemUpdateSettings.id, 1))
    .limit(1);
  if (existing[0]) return existing[0];

  const defaultUrl = getEnv().UPDATE_MANIFEST_URL ?? "";
  await db
    .insert(systemUpdateSettings)
    .values({
      id: 1,
      channel: "stable",
      manifestUrl: defaultUrl,
      autoCheckEnabled: true,
      checkIntervalHours: 12,
      lastCheckStatus: "never",
    })
    .onConflictDoNothing();

  const loaded = await db
    .select()
    .from(systemUpdateSettings)
    .where(eq(systemUpdateSettings.id, 1))
    .limit(1);
  return loaded[0]!;
}

export async function getMaintenanceState(db: Database): Promise<SystemMaintenanceStateRow> {
  const existing = await db
    .select()
    .from(systemMaintenanceState)
    .where(eq(systemMaintenanceState.id, 1))
    .limit(1);
  if (existing[0]) return existing[0];

  await db
    .insert(systemMaintenanceState)
    .values({ id: 1, enabled: false, reason: "" })
    .onConflictDoNothing();

  const reloaded = await db
    .select()
    .from(systemMaintenanceState)
    .where(eq(systemMaintenanceState.id, 1))
    .limit(1);
  return reloaded[0]!;
}

export async function setMaintenanceState(
  db: Database,
  input: {
    enabled: boolean;
    reason?: string;
    runPublicId?: string | null;
    actorAccountId?: number | null;
    clock?: { now: () => Date };
  }
): Promise<SystemMaintenanceStateRow> {
  const now = (input.clock ?? systemClock).now();
  await getMaintenanceState(db);
  const updated = await db
    .update(systemMaintenanceState)
    .set({
      enabled: input.enabled,
      reason: input.reason ?? "",
      runPublicId: input.runPublicId ?? null,
      enabledByAccountId: input.actorAccountId ?? null,
      updatedAt: now,
    })
    .where(eq(systemMaintenanceState.id, 1))
    .returning();
  return updated[0]!;
}

export async function getUpdateOverview(
  db: Database,
  options?: { extraTrustedKeys?: Readonly<Record<string, string>> }
): Promise<UpdateOverview> {
  const currentVersion = getAppVersion();
  const [settings, maintenance, runs] = await Promise.all([
    ensureUpdateSettingsRow(db),
    getMaintenanceState(db),
    db
      .select()
      .from(systemUpdateRuns)
      .orderBy(desc(systemUpdateRuns.createdAt), desc(systemUpdateRuns.id))
      .limit(20),
  ]);

  let latestManifest: Omit<SignedUpdateManifest, "signature"> | null = null;
  let hasUpdateAvailable = false;
  let signatureValidForCachedManifest = false;

  if (settings.latestManifestJson) {
    try {
      const verified = verifySignedManifest(settings.latestManifestJson, {
        currentVersion,
        allowedChannel: settings.channel === "preview" ? "preview" : "stable",
        extraTrustedKeys: options?.extraTrustedKeys,
      });
      const { signature: _omitSig, ...safeManifest } = verified.manifest;
      void _omitSig;
      latestManifest = safeManifest;
      hasUpdateAvailable = verified.isUpgradeAvailable;
      signatureValidForCachedManifest = true;
    } catch {
      const rawParsed = signedUpdateManifestSchema.safeParse(settings.latestManifestJson);
      if (rawParsed.success) {
        const { signature: _omitSig, ...safeManifest } = rawParsed.data;
        void _omitSig;
        latestManifest = safeManifest;
        try {
          hasUpdateAvailable = compareSemver(rawParsed.data.version, currentVersion) > 0;
        } catch {
          hasUpdateAvailable = false;
        }
      }
    }
  }

  const backupRun = runs.find((r) => Boolean(r.backupPath)) ?? null;

  return {
    currentVersion,
    settings: {
      channel: settings.channel === "preview" ? "preview" : "stable",
      manifestUrl: settings.manifestUrl,
      autoCheckEnabled: settings.autoCheckEnabled,
      checkIntervalHours: settings.checkIntervalHours,
      lastCheckedAt: settings.lastCheckedAt ? settings.lastCheckedAt.toISOString() : null,
      lastCheckStatus: settings.lastCheckStatus,
      lastCheckError: settings.lastCheckError,
      consecutiveFailures: settings.consecutiveFailures,
      nextRetryAt: settings.nextRetryAt ? settings.nextRetryAt.toISOString() : null,
    },
    latestManifest,
    hasUpdateAvailable,
    signatureValidForCachedManifest,
    maintenanceState: {
      enabled: maintenance.enabled,
      reason: maintenance.reason,
      runPublicId: maintenance.runPublicId,
      updatedAt: maintenance.updatedAt.toISOString(),
    },
    recentRuns: runs.map(toRunView),
    lastSuccessfulBackup: backupRun
      ? {
          runPublicId: backupRun.publicId,
          backupPath: backupRun.backupPath,
          at: (backupRun.finishedAt ?? backupRun.createdAt).toISOString(),
        }
      : null,
  };
}

export async function updateChannelSettings(
  db: Database,
  input: {
    channel?: UpdateChannel;
    autoCheckEnabled?: boolean;
    checkIntervalHours?: number;
    manifestUrl?: string;
    confirmPreviewChannel?: boolean;
    actorAccountId: number;
    clock?: { now: () => Date };
  }
): Promise<SystemUpdateSettingsRow> {
  const current = await ensureUpdateSettingsRow(db);
  const now = (input.clock ?? systemClock).now();

  if (input.channel === "preview" && current.channel !== "preview" && !input.confirmPreviewChannel) {
    throw new UpdaterError(
      "PREVIEW_CONFIRMATION_REQUIRED",
      400,
      "开启 Preview 测试通道必须由管理员显式确认风险"
    );
  }

  if (typeof input.manifestUrl === "string") {
    const trimmedUrl = input.manifestUrl.trim();
    if (!isAllowedManifestUrl(trimmedUrl)) {
      throw new UpdaterError(
        "INVALID_MANIFEST_URL",
        400,
        "更新清单地址仅支持公网 HTTPS 协议，且禁止指向 localhost、环回地址及任何内网/元数据 IP"
      );
    }
  }

  const nextInterval =
    typeof input.checkIntervalHours === "number"
      ? Math.max(1, Math.min(168, Math.trunc(input.checkIntervalHours)))
      : current.checkIntervalHours;

  const updated = await db
    .update(systemUpdateSettings)
    .set({
      channel: input.channel ?? current.channel,
      autoCheckEnabled:
        typeof input.autoCheckEnabled === "boolean"
          ? input.autoCheckEnabled
          : current.autoCheckEnabled,
      checkIntervalHours: nextInterval,
      manifestUrl:
        typeof input.manifestUrl === "string" ? input.manifestUrl.trim() : current.manifestUrl,
      updatedByAccountId: input.actorAccountId,
      updatedAt: now,
    })
    .where(eq(systemUpdateSettings.id, 1))
    .returning();

  return updated[0]!;
}

/**
 * 客户端 Pull 主动检测官方签名更新清单（零用户业务数据/邮箱/域名上传；失败退避重试，绝不影响主站正常运行）。
 */
export async function checkForUpdates(
  deps: UpdaterDeps,
  options: {
    trigger: "scheduled" | "manual";
    actorAccountId?: number;
    force?: boolean;
  }
): Promise<{
  status: "not_configured" | "skipped_backoff" | "up_to_date" | "update_available" | "error";
  error?: string;
  overview: UpdateOverview;
}> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const currentVersion = getAppVersion();
  const settings = await ensureUpdateSettingsRow(deps.db);
  const manifestUrl = (deps.manifestUrl || settings.manifestUrl || "").trim();

  if (!manifestUrl) {
    await deps.db
      .update(systemUpdateSettings)
      .set({
        lastCheckedAt: now,
        lastCheckStatus: "not_configured",
        lastCheckError: "",
        updatedAt: now,
      })
      .where(eq(systemUpdateSettings.id, 1));
    return {
      status: "not_configured",
      overview: await getUpdateOverview(deps.db, { extraTrustedKeys: deps.extraTrustedKeys }),
    };
  }

  if (options.trigger === "scheduled" && !options.force) {
    if (!settings.autoCheckEnabled) {
      return {
        status: "skipped_backoff",
        overview: await getUpdateOverview(deps.db, { extraTrustedKeys: deps.extraTrustedKeys }),
      };
    }
    if (settings.nextRetryAt && settings.nextRetryAt > now) {
      return {
        status: "skipped_backoff",
        overview: await getUpdateOverview(deps.db, { extraTrustedKeys: deps.extraTrustedKeys }),
      };
    }
    if (settings.lastCheckedAt) {
      const intervalMs = settings.checkIntervalHours * 60 * 60 * 1000;
      if (now.getTime() - settings.lastCheckedAt.getTime() < intervalMs) {
        return {
          status: "skipped_backoff",
          overview: await getUpdateOverview(deps.db, { extraTrustedKeys: deps.extraTrustedKeys }),
        };
      }
    }
  }

  const envManifestUrl = (getEnv().UPDATE_MANIFEST_URL ?? "").trim();
  const matchesTrustedEnv = Boolean(deps.manifestUrl) || (Boolean(envManifestUrl) && manifestUrl === envManifestUrl);

  if (!isAllowedManifestUrl(manifestUrl, { allowTrustedLoopbackHttp: matchesTrustedEnv })) {
    const errMsg = "更新清单地址不符合安全协议校验规则";
    await deps.db
      .update(systemUpdateSettings)
      .set({
        lastCheckedAt: now,
        lastCheckStatus: "error",
        lastCheckError: errMsg,
        consecutiveFailures: settings.consecutiveFailures + 1,
        updatedAt: now,
      })
      .where(eq(systemUpdateSettings.id, 1));
    return {
      status: "error",
      error: errMsg,
      overview: await getUpdateOverview(deps.db, { extraTrustedKeys: deps.extraTrustedKeys }),
    };
  }

  const fetchImpl = deps.fetchFn ?? fetch;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let res: Response;
    try {
      res = await fetchImpl(manifestUrl, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": `HelloPit-Updater/${currentVersion}`,
        },
        cache: "no-store",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const rawJson: unknown = await res.json();
    const minSeq =
      settings.latestManifestJson &&
      typeof (settings.latestManifestJson as Record<string, unknown>).sequence === "number"
        ? Number((settings.latestManifestJson as Record<string, unknown>).sequence)
        : 0;

    const verified = verifySignedManifest(rawJson, {
      currentVersion,
      allowedChannel: settings.channel === "preview" ? "preview" : "stable",
      minAcceptedSequence: minSeq,
      extraTrustedKeys: deps.extraTrustedKeys,
    });

    await deps.db
      .update(systemUpdateSettings)
      .set({
        lastCheckedAt: now,
        lastCheckStatus: verified.isUpgradeAvailable ? "update_available" : "up_to_date",
        lastCheckError: "",
        consecutiveFailures: 0,
        nextRetryAt: null,
        latestManifestJson: verified.manifest as unknown as Record<string, unknown>,
        updatedAt: now,
      })
      .where(eq(systemUpdateSettings.id, 1));

    return {
      status: verified.isUpgradeAvailable ? "update_available" : "up_to_date",
      overview: await getUpdateOverview(deps.db, { extraTrustedKeys: deps.extraTrustedKeys }),
    };
  } catch (error) {
    const failures = settings.consecutiveFailures + 1;
    const backoffMinutes = Math.min(24 * 60, 15 * Math.pow(2, Math.max(0, failures - 1)));
    const nextRetryAt = new Date(now.getTime() + backoffMinutes * 60 * 1000);
    const errMsg = error instanceof Error ? error.message : String(error);

    await deps.db
      .update(systemUpdateSettings)
      .set({
        lastCheckedAt: now,
        lastCheckStatus: "error",
        lastCheckError: errMsg.slice(0, 500),
        consecutiveFailures: failures,
        nextRetryAt,
        updatedAt: now,
      })
      .where(eq(systemUpdateSettings.id, 1));

    logger.warn("Update manifest check failed with exponential backoff", {
      trigger: options.trigger,
      consecutiveFailures: failures,
      nextRetryAt: nextRetryAt.toISOString(),
      error: errMsg,
    });

    return {
      status: "error",
      error: errMsg,
      overview: await getUpdateOverview(deps.db, { extraTrustedKeys: deps.extraTrustedKeys }),
    };
  }
}

export async function runUpdatePreflight(
  deps: UpdaterDeps,
  options: { targetVersion?: string } = {}
): Promise<UpdatePreflightReport> {
  const currentVersion = getAppVersion();
  const env = getEnv();
  const requiredMb = env.UPDATE_MIN_DISK_FREE_MB;
  const settings = await ensureUpdateSettingsRow(deps.db);

  let manifestOk = false;
  let manifestDetail = "尚未获取到合法已验签的更新清单";
  let targetVersion: string | null = options.targetVersion ?? null;
  let expandContractOk = false;
  let expandContractDetail = "未找到目标版本迁移兼容性声明";

  if (settings.latestManifestJson) {
    try {
      const verified = verifySignedManifest(settings.latestManifestJson, {
        currentVersion,
        allowedChannel: settings.channel === "preview" ? "preview" : "stable",
        extraTrustedKeys: deps.extraTrustedKeys,
      });
      if (options.targetVersion && verified.manifest.version !== options.targetVersion) {
        manifestDetail = `缓存清单版本 ${verified.manifest.version} 与请求目标版本 ${options.targetVersion} 不一致`;
      } else if (!verified.isUpgradeAvailable) {
        manifestDetail = `当前版本 ${currentVersion} 已为最新（清单版本 ${verified.manifest.version}）`;
      } else {
        manifestOk = true;
        targetVersion = verified.manifest.version;
        manifestDetail = `Ed25519 验签通过（keyId=${verified.manifest.keyId}, sequence=${verified.manifest.sequence}）`;
        expandContractOk = verified.manifest.migrationInfo.expandContractOnly;
        expandContractDetail = expandContractOk
          ? `前向兼容 Expand-Contract 校验通过（requiredDbVersion=${verified.manifest.requiredDatabaseVersion}）`
          : "目标版本包含非兼容破坏性迁移";
      }
    } catch (err) {
      manifestDetail = err instanceof Error ? err.message : String(err);
    }
  }

  let availableMb = 0;
  let diskOk = false;
  let diskDetail = "";
  try {
    const checkPath = os.platform() === "win32" ? process.cwd() : "/";
    const stats = await fs.statfs(checkPath);
    availableMb = Math.floor((Number(stats.bavail) * Number(stats.bsize)) / (1024 * 1024));
    diskOk = availableMb >= requiredMb;
    diskDetail = diskOk
      ? `可用磁盘空间 ${availableMb} MB >= ${requiredMb} MB`
      : `可用磁盘空间不足：${availableMb} MB < ${requiredMb} MB`;
  } catch (err) {
    diskDetail = `磁盘探测失败：${err instanceof Error ? err.message : String(err)}`;
  }

  const [pgOk, redisOk, activeRuns] = await Promise.all([
    deps.db
      .execute(sql`SELECT 1`)
      .then(() => true)
      .catch(() => checkDatabaseHealth().catch(() => false)),
    (deps.redis
      ? deps.redis.ping().then((pong) => pong === "PONG")
      : checkRedisHealth()
    ).catch(() => false),
    deps.db
      .select({ publicId: systemUpdateRuns.publicId, status: systemUpdateRuns.status })
      .from(systemUpdateRuns)
      .where(notInArray(systemUpdateRuns.status, ACTIVE_UPDATE_STATUSES_TERMINAL))
      .limit(1),
  ]);

  const noActiveRun = activeRuns.length === 0;
  const passed = manifestOk && expandContractOk && diskOk && pgOk && redisOk && noActiveRun;

  return {
    passed,
    currentVersion,
    targetVersion,
    checks: {
      manifestValid: { ok: manifestOk, detail: manifestDetail },
      diskSpaceOk: { ok: diskOk, availableMb, requiredMb, detail: diskDetail },
      postgresOk: { ok: pgOk, detail: pgOk ? "PostgreSQL 连接健康" : "PostgreSQL 健康检查失败" },
      redisOk: { ok: redisOk, detail: redisOk ? "Redis 连接健康" : "Redis 健康检查失败" },
      noActiveRun: {
        ok: noActiveRun,
        detail: noActiveRun
          ? "当前无正在进行的升级任务"
          : `存在进行中任务 #${activeRuns[0]!.publicId}（${activeRuns[0]!.status}）`,
      },
      migrationExpandContractOk: { ok: expandContractOk, detail: expandContractDetail },
    },
  };
}

/**
 * 在 Web 端仅执行验签、预检并原子写入升级排队工单（严格隔离：Web 永不执行 Shell 或操纵 Docker）。
 */
export async function requestSystemUpdate(
  deps: UpdaterDeps,
  input: {
    actorAccountId: number;
    targetVersion: string;
    reason?: string;
  }
): Promise<UpdateRunSummaryView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const currentVersion = getAppVersion();
  const settings = await ensureUpdateSettingsRow(deps.db);

  if (!settings.latestManifestJson) {
    throw new UpdaterError("NO_SIGNED_MANIFEST", 409, "尚未检测到可安装的有效签名更新清单");
  }

  const verified = verifySignedManifest(settings.latestManifestJson, {
    currentVersion,
    allowedChannel: settings.channel === "preview" ? "preview" : "stable",
    extraTrustedKeys: deps.extraTrustedKeys,
  });

  if (verified.manifest.version !== input.targetVersion.trim()) {
    throw new UpdaterError(
      "TARGET_VERSION_MISMATCH",
      409,
      `请求版本 ${input.targetVersion} 与当前已验签最新版本 ${verified.manifest.version} 不匹配`
    );
  }
  if (!verified.isUpgradeAvailable) {
    throw new UpdaterError("ALREADY_UP_TO_DATE", 409, "当前系统已处于该版本，无需重复升级");
  }

  const preflight = await runUpdatePreflight(deps, {
    targetVersion: verified.manifest.version,
  });
  if (!preflight.checks.diskSpaceOk.ok) {
    throw new UpdaterError("INSUFFICIENT_DISK_SPACE", 409, preflight.checks.diskSpaceOk.detail);
  }
  if (!preflight.checks.postgresOk.ok || !preflight.checks.redisOk.ok) {
    throw new UpdaterError("DEPENDENCY_UNHEALTHY", 503, "数据库或 Redis 当前不健康，暂停升级入队");
  }

  try {
    const created = await withPublicIdCollisionRetry(async (publicId) => {
      try {
        const rows = await deps.db
          .insert(systemUpdateRuns)
          .values({
            publicId,
            fromVersion: currentVersion,
            toVersion: verified.manifest.version,
            channel: verified.manifest.channel,
            status: "queued",
            manifestVersion: verified.manifest.version,
            manifestSequence: verified.manifest.sequence,
            manifestSha256: verified.manifestSha256,
            artifactSha256: verified.manifest.artifactSha256.toLowerCase(),
            signatureVerified: true,
            checksumVerified: false,
            previousVersion: currentVersion,
            preflightJson: preflight as unknown as Record<string, unknown>,
            stepLogsJson: [
              {
                step: "queued_by_admin",
                status: "ok",
                detail: input.reason?.trim()
                  ? `管理员触发在线升级并进入隔离执行队列：${input.reason.trim()}`
                  : "管理员触发在线升级并进入隔离执行队列",
                at: now.toISOString(),
              },
            ],
            triggeredByAccountId: input.actorAccountId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        return rows[0]!;
      } catch (insertErr) {
        const pgErr = (insertErr as { cause?: { constraint?: string }; constraint?: string });
        const constraint = pgErr?.constraint ?? pgErr?.cause?.constraint;
        if (constraint === "system_update_runs_single_active_uq") {
          throw new UpdaterError(
            "UPDATE_ALREADY_IN_PROGRESS",
            409,
            "当前已有正在执行或排队的系统更新任务，禁止重复触发或并发操作"
          );
        }
        throw insertErr;
      }
    });

    const view = toRunView(created);
    await publishRealtimeEvent(privateAdminChannel(), "admin.update_run_changed", "admin", {
      runPublicId: view.publicId,
      status: view.status,
      targetVersion: view.toVersion,
    });

    return view;
  } catch (err) {
    if (err instanceof UpdaterError) throw err;
    const pgErr = err as { code?: string; cause?: { code?: string; constraint?: string }; constraint?: string };
    const code = pgErr?.code ?? pgErr?.cause?.code;
    if (code === "23505") {
      throw new UpdaterError(
        "UPDATE_ALREADY_IN_PROGRESS",
        409,
        "当前已有正在执行或排队的系统更新任务，禁止重复触发或并发操作"
      );
    }
    throw err;
  }
}

export async function claimNextQueuedUpdateRun(
  db: Database,
  updaterLockId: string,
  clock: { now: () => Date } = systemClock
): Promise<SystemUpdateRunRow | null> {
  const now = clock.now();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(systemUpdateRuns)
      .where(eq(systemUpdateRuns.status, "queued"))
      .orderBy(systemUpdateRuns.id)
      .for("update")
      .limit(1);

    const candidate = rows[0];
    if (!candidate) return null;

    const updated = await tx
      .update(systemUpdateRuns)
      .set({
        status: "preflight",
        updaterLockId,
        startedAt: now,
        updatedAt: now,
      })
      .where(eq(systemUpdateRuns.id, candidate.id))
      .returning();

    return updated[0] ?? null;
  });
}

export async function findInterruptedUpdateRuns(
  db: Database
): Promise<SystemUpdateRunRow[]> {
  return db
    .select()
    .from(systemUpdateRuns)
    .where(notInArray(systemUpdateRuns.status, [...ACTIVE_UPDATE_STATUSES_TERMINAL, "queued"]))
    .orderBy(systemUpdateRuns.id);
}

export async function transitionUpdateRunState(
  db: Database,
  runPublicId: string,
  patch: {
    status?: UpdateRunStatus;
    signatureVerified?: boolean;
    checksumVerified?: boolean;
    backupPath?: string;
    errorMessage?: string;
    finishedAt?: Date | null;
    appendLog?: { step: string; status: "ok" | "warn" | "error"; detail: string; at?: string };
    clock?: { now: () => Date };
  }
): Promise<SystemUpdateRunRow> {
  const now = (patch.clock ?? systemClock).now();
  const row = await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(systemUpdateRuns)
      .where(eq(systemUpdateRuns.publicId, runPublicId))
      .for("update")
      .limit(1);

    const found = existing[0];
    if (!found) {
      throw new UpdaterError("UPDATE_RUN_NOT_FOUND", 404, `未找到更新任务：${runPublicId}`);
    }

    const currentLogs = Array.isArray(found.stepLogsJson) ? found.stepLogsJson : [];
    const nextLogs = patch.appendLog
      ? [
          ...currentLogs,
          {
            step: patch.appendLog.step,
            status: patch.appendLog.status,
            detail: patch.appendLog.detail,
            at: patch.appendLog.at ?? now.toISOString(),
          },
        ]
      : currentLogs;

    const updated = await tx
      .update(systemUpdateRuns)
      .set({
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.signatureVerified !== undefined
          ? { signatureVerified: patch.signatureVerified }
          : {}),
        ...(patch.checksumVerified !== undefined
          ? { checksumVerified: patch.checksumVerified }
          : {}),
        ...(patch.backupPath !== undefined ? { backupPath: patch.backupPath } : {}),
        ...(patch.errorMessage !== undefined ? { errorMessage: patch.errorMessage } : {}),
        ...(patch.finishedAt !== undefined ? { finishedAt: patch.finishedAt } : {}),
        stepLogsJson: nextLogs,
        updatedAt: now,
      })
      .where(eq(systemUpdateRuns.id, found.id))
      .returning();

    return updated[0]!;
  });

  await publishRealtimeEvent(privateAdminChannel(), "admin.update_run_changed", "admin", {
    runPublicId: row.publicId,
    status: row.status,
    targetVersion: row.toVersion,
  });

  return row;
}
