"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { UpdateOverview, UpdatePreflightReport } from "@/modules/updater";
import { formatDateTimeCn, formatUpdateRunStatus } from "@/shared/copy/labels";

interface AdminUpdatesClientProps {
  initialOverview: UpdateOverview;
  initialReauthenticated: boolean;
}

const STATUS_BADGE: Record<string, string> = {
  succeeded: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200",
  rolled_back: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  failed: "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300",
  queued: "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200",
};

export function AdminUpdatesClient({
  initialOverview,
  initialReauthenticated,
}: AdminUpdatesClientProps) {
  const router = useRouter();
  const [overview, setOverview] = useState<UpdateOverview>(initialOverview);
  const [reauthenticated, setReauthenticated] = useState(initialReauthenticated);
  const [reauthPassword, setReauthPassword] = useState("");
  const [manifestUrlInput, setManifestUrlInput] = useState(
    initialOverview.settings.manifestUrl
  );
  const [channelInput, setChannelInput] = useState<"stable" | "preview">(
    initialOverview.settings.channel
  );
  const [autoCheckInput, setAutoCheckInput] = useState(
    initialOverview.settings.autoCheckEnabled
  );
  const [confirmPreview, setConfirmPreview] = useState(false);
  const [applyReason, setApplyReason] = useState("");
  const [preflight, setPreflight] = useState<UpdatePreflightReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function clearFeedback() {
    setNotice(null);
    setError(null);
  }

  async function refreshOverview() {
    const res = await fetch("/api/v1/admin/updates", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { overview?: UpdateOverview };
      if (json.overview) setOverview(json.overview);
    }
  }

  return (
    <div className="space-y-5 text-xs">
      {error ? (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}
      {notice ? (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          {notice}
        </div>
      ) : null}

      {overview.maintenanceState.enabled ? (
        <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <strong>受控维护模式生效中：</strong>
          {overview.maintenanceState.reason || "系统更新执行中"}（任务 #{overview.maintenanceState.runPublicId ?? "-"}）
        </div>
      ) : null}

      {/* 高敏密码重验证卡片 */}
      <section className="space-y-2 rounded border border-neutral-200 bg-neutral-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-950/40">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              高敏管理员身份重验证（升级触发与预览通道切换必需）
            </h2>
            <p className="text-[11px] text-neutral-500">
              在线升级由与 Web 完全隔离的独立特权 Updater 执行进程受理，Web 进程严禁直接调用 Shell 或 Docker。
            </p>
          </div>
          <span
            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
              reauthenticated
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                : "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
            }`}
          >
            {reauthenticated ? "已重验证（当前会话可触发升级）" : "未重验证"}
          </span>
        </div>
        {!reauthenticated ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              clearFeedback();
              setBusy(true);
              try {
                const res = await fetch("/api/v1/auth/reauthenticate", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ currentPassword: reauthPassword }),
                });
                const json = (await res.json().catch(() => ({}))) as {
                  error?: { message?: string };
                };
                if (!res.ok) {
                  setError(json.error?.message ?? "密码重验证失败");
                  return;
                }
                setReauthenticated(true);
                setReauthPassword("");
                setNotice("管理员身份重验证成功，当前会话已具备发起在线更新权限。");
              } finally {
                setBusy(false);
              }
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="password"
              required
              placeholder="输入当前管理员登录密码"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-900"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
            >
              确认重验证
            </button>
          </form>
        ) : null}
      </section>

      {/* 版本总览与手动检测 */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded border border-neutral-200 p-3 dark:border-neutral-800">
          <div className="text-[11px] text-neutral-500">当前安装版本</div>
          <div className="mt-1 font-mono text-base font-bold text-neutral-900 dark:text-neutral-100">
            {overview.currentVersion}
          </div>
        </div>
        <div className="rounded border border-neutral-200 p-3 dark:border-neutral-800">
          <div className="text-[11px] text-neutral-500">最新检测到版本</div>
          <div className="mt-1 font-mono text-base font-bold text-neutral-900 dark:text-neutral-100">
            {overview.latestManifest?.version ?? "未检测到"}
          </div>
          {overview.hasUpdateAvailable ? (
            <span className="mt-1 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
              发现可用更新
            </span>
          ) : null}
        </div>
        <div className="rounded border border-neutral-200 p-3 dark:border-neutral-800">
          <div className="text-[11px] text-neutral-500">更新通道 / 自动检测</div>
          <div className="mt-1 font-medium">
            {overview.settings.channel} ·{" "}
            {overview.settings.autoCheckEnabled
              ? `每 ${overview.settings.checkIntervalHours} 小时自动检测`
              : "已关闭自动检测"}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">
            上次检测：
            {overview.settings.lastCheckedAt
              ? `${overview.settings.lastCheckedAt.slice(0, 16).replace("T", " ")} UTC（${overview.settings.lastCheckStatus}）`
              : "从未检测"}
          </div>
        </div>
        <div className="rounded border border-neutral-200 p-3 dark:border-neutral-800">
          <div className="text-[11px] text-neutral-500">最近一次更新备份</div>
          <div className="mt-1 break-all font-mono text-[11px]">
            {overview.lastSuccessfulBackup
              ? overview.lastSuccessfulBackup.backupPath
              : "暂无在线更新备份记录"}
          </div>
          {overview.lastSuccessfulBackup ? (
            <div className="mt-0.5 text-[10px] text-neutral-500">
              {overview.lastSuccessfulBackup.at.slice(0, 16).replace("T", " ")} UTC
            </div>
          ) : null}
        </div>
      </section>

      {/* 手动检查更新与通道设置 */}
      <section className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              更新源检测与通道设置（Pull 模式 · 零业务数据上报）
            </h2>
            <p className="text-[11px] text-neutral-500">
              更新检测默认每 12 小时执行一次，遇到远端不可达将指数退避重试，绝不影响社区正常访问。
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              clearFeedback();
              setBusy(true);
              try {
                const res = await fetch("/api/v1/admin/updates/check", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: "{}",
                });
                const json = (await res.json().catch(() => ({}))) as {
                  status?: string;
                  error?: string | { message?: string };
                  overview?: UpdateOverview;
                };
                if (json.overview) setOverview(json.overview);
                if (!res.ok) {
                  const errMsg =
                    typeof json.error === "string"
                      ? json.error
                      : json.error?.message;
                  setError(errMsg ?? "手动检查更新失败");
                  return;
                }
                if (json.status === "error") {
                  setError(`检查更新异常：${typeof json.error === "string" ? json.error : "远端不可达或验签失败"}`);
                  return;
                }
                setNotice(`更新检查完成，状态：${json.status}`);
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            立即检查更新
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            clearFeedback();
            setBusy(true);
            try {
              const res = await fetch("/api/v1/admin/updates/settings", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  channel: channelInput,
                  autoCheckEnabled: autoCheckInput,
                  manifestUrl: manifestUrlInput,
                  confirmPreviewChannel: channelInput === "preview" ? confirmPreview : undefined,
                }),
              });
              const json = (await res.json().catch(() => ({}))) as {
                overview?: UpdateOverview;
                error?: { message?: string };
              };
              if (!res.ok || !json.overview) {
                setError(json.error?.message ?? "保存更新通道配置失败");
                return;
              }
              setOverview(json.overview);
              setNotice("更新通道与检查策略已保存并写入审计日志。");
              router.refresh();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 border-t border-neutral-100 pt-3 sm:grid-cols-2 dark:border-neutral-800"
        >
          <label className="block">
            <span className="font-medium">官方更新清单地址（仅支持公网 HTTPS）</span>
            <input
              type="url"
              placeholder="https://releases.hellopit.invalid/manifest.json"
              value={manifestUrlInput}
              onChange={(e) => setManifestUrlInput(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-300 px-2.5 py-1 font-mono dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>
          <label className="block">
            <span className="font-medium">更新通道（Preview 测试通道默认关闭）</span>
            <select
              value={channelInput}
              onChange={(e) => setChannelInput(e.target.value as "stable" | "preview")}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            >
              <option value="stable">Stable 稳定通道（推荐）</option>
              <option value="preview">Preview 测试通道（须显式确认）</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={autoCheckInput}
              onChange={(e) => setAutoCheckInput(e.target.checked)}
            />
            启用每 12 小时自动后台 Pull 检测
          </label>
          {channelInput === "preview" ? (
            <label className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <input
                type="checkbox"
                checked={confirmPreview}
                onChange={(e) => setConfirmPreview(e.target.checked)}
              />
              我已了解并同意启用 Preview 测试通道（高敏操作需密码重验证）
            </label>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="rounded border border-neutral-300 px-3 py-1.5 font-medium hover:bg-neutral-50 sm:col-span-2 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            保存更新通道配置
          </button>
        </form>

        {overview.settings.lastCheckError ? (
          <p className="text-[11px] text-red-600 dark:text-red-400">
            最近检查异常（连续失败 {overview.settings.consecutiveFailures} 次）：
            {overview.settings.lastCheckError}
          </p>
        ) : null}
      </section>

      {/* 新版本详情、完整性校验、预检与升级执行 */}
      <section className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            更新包完整性校验、迁移说明与受控在线升级
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              clearFeedback();
              setBusy(true);
              try {
                const res = await fetch("/api/v1/admin/updates/preflight", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    targetVersion: overview.latestManifest?.version,
                  }),
                });
                const json = (await res.json().catch(() => ({}))) as {
                  preflight?: UpdatePreflightReport;
                  error?: { message?: string };
                };
                if (!res.ok || !json.preflight) {
                  setError(json.error?.message ?? "兼容性预检失败");
                  return;
                }
                setPreflight(json.preflight);
                setNotice(
                  json.preflight.passed ? "升级前置兼容性与磁盘健康检查全部通过" : "部分前置检查未通过，请排查"
                );
              } finally {
                setBusy(false);
              }
            }}
            className="rounded border border-neutral-300 px-3 py-1 font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            执行兼容性预检
          </button>
        </div>

        {overview.latestManifest ? (
          <div className="space-y-2 rounded border border-neutral-100 bg-neutral-50/50 p-3 dark:border-neutral-800 dark:bg-neutral-950/30">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold">
                目标版本：{overview.latestManifest.version}
              </span>
              <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] dark:bg-neutral-800">
                通道：{overview.latestManifest.channel}
              </span>
              <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] dark:bg-neutral-800">
                安全等级：{overview.latestManifest.securitySeverity}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  overview.signatureValidForCachedManifest
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                }`}
              >
                {overview.signatureValidForCachedManifest
                  ? `Ed25519 数字签名有效 (${overview.latestManifest.keyId})`
                  : "签名校验未通过"}
              </span>
            </div>
            <div className="text-[11px] text-neutral-600 dark:text-neutral-300">
              发布日期：{overview.latestManifest.releaseDate} · 最低基线：{overview.latestManifest.minimumSupportedVersion} · 数据库迁移要求：
              {overview.latestManifest.migrationInfo.hasSchemaChanges
                ? `有增量迁移（Expand-Contract=${overview.latestManifest.migrationInfo.expandContractOnly ? "是" : "否"}；要求库版本 ${overview.latestManifest.requiredDatabaseVersion}）`
                : "无结构迁移"}
            </div>
            <div className="break-all font-mono text-[10px] text-neutral-500">
              Artifact SHA-256: {overview.latestManifest.artifactSha256} · Digest: {overview.latestManifest.dockerImageDigest}
            </div>
            <div className="rounded border border-neutral-200 bg-white p-2 text-[11px] whitespace-pre-wrap dark:border-neutral-800 dark:bg-neutral-900">
              {overview.latestManifest.releaseNotes}
            </div>
          </div>
        ) : (
          <p className="text-neutral-500">当前暂无缓存的更新清单，请先配置清单地址并点击「立即检查更新」。</p>
        )}

        {preflight ? (
          <div className="space-y-1 rounded border border-neutral-200 p-3 text-[11px] dark:border-neutral-800">
            <div className="font-semibold">
              预检结论：{preflight.passed ? "通过，允许提交在线升级任务" : "阻断，存在未满足前置条件"}
            </div>
            {Object.entries(preflight.checks).map(([k, v]) => (
              <div key={k} className={v.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-400"}>
                • {k}: {v.ok ? "OK" : "FAIL"} — {v.detail}
              </div>
            ))}
          </div>
        ) : null}

        {overview.hasUpdateAvailable && overview.latestManifest ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
            <input
              type="text"
              placeholder="升级变更备注（可选，记入不可篡改审计日志）"
              value={applyReason}
              onChange={(e) => setApplyReason(e.target.value)}
              className="flex-1 rounded border border-neutral-300 px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            />
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                clearFeedback();
                setBusy(true);
                try {
                  const res = await fetch("/api/v1/admin/updates/apply", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      targetVersion: overview.latestManifest!.version,
                      reason: applyReason,
                    }),
                  });
                  const json = (await res.json().catch(() => ({}))) as {
                    run?: { publicId: string };
                    overview?: UpdateOverview;
                    error?: { message?: string };
                  };
                  if (!res.ok || !json.run) {
                    setError(json.error?.message ?? "触发在线升级失败");
                    return;
                  }
                  if (json.overview) setOverview(json.overview);
                  setApplyReason("");
                  setNotice(`在线升级任务 #${json.run.publicId} 已进入隔离 Updater 执行队列。`);
                  await refreshOverview();
                  router.refresh();
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded bg-emerald-700 px-4 py-1.5 font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              执行受控在线升级至 {overview.latestManifest.version}
            </button>
          </div>
        ) : null}
      </section>

      {/* 历史升级记录与失败恢复详情 */}
      <section className="space-y-2 rounded border border-neutral-200 p-4 dark:border-neutral-800">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            历史升级记录与失败恢复状态（{overview.recentRuns.length}）
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => void refreshOverview()}
            className="rounded border border-neutral-300 px-2 py-0.5 text-[11px] hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            刷新进度
          </button>
        </div>
        {overview.recentRuns.length === 0 ? (
          <p className="text-neutral-500">暂无在线升级执行记录。</p>
        ) : (
          <div className="space-y-2">
            {overview.recentRuns.map((run) => (
              <div
                key={run.publicId}
                className="rounded border border-neutral-100 p-2.5 dark:border-neutral-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold">#{run.publicId}</span>
                    <span>
                      {run.fromVersion} → {run.toVersion} ({run.channel})
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        STATUS_BADGE[run.status] ?? "bg-[var(--hp-surface-muted)] text-[var(--hp-text-muted)]"
                      }`}
                    >
                      {formatUpdateRunStatus(run.status)}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--hp-text-muted)]">
                    {formatDateTimeCn(run.createdAt)} UTC
                  </span>
                </div>
                {run.backupPath ? (
                  <div className="mt-1 break-all font-mono text-[10px] text-neutral-500">
                    备份位置：{run.backupPath} · 验签：{run.signatureVerified ? "OK" : "NO"} · SHA256：{run.checksumVerified ? "OK" : "NO"}
                  </div>
                ) : null}
                {run.errorMessage ? (
                  <div className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    失败原因：{run.errorMessage}
                  </div>
                ) : null}
                {run.stepLogs.length > 0 ? (
                  <ul className="mt-1.5 space-y-0.5 border-t border-neutral-100 pt-1.5 text-[10px] text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
                    {run.stepLogs.map((entry, idx) => (
                      <li key={`${run.publicId}-${idx}`}>
                        [{entry.status.toUpperCase()}] {entry.step}: {entry.detail}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
