"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import { StatisticsPanel, StatusIndicator } from "@/components/business";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  NativeSelect,
  toast,
} from "@/components/ui";
import type { UpdateOverview, UpdatePreflightReport } from "@/modules/updater";
import {
  formatDateTimeCn,
  formatUpdateChannel,
  formatUpdateRunStatus,
  formatUpdateSeverity,
} from "@/shared/copy/labels";

interface AdminUpdatesClientProps {
  initialOverview: UpdateOverview;
  initialReauthenticated: boolean;
}

function getRunStatusTone(status: string): "success" | "warning" | "error" | "info" | "neutral" {
  switch (status) {
    case "succeeded":
      return "success";
    case "rolled_back":
    case "rolling_back":
    case "maintenance":
      return "warning";
    case "failed":
      return "error";
    case "queued":
    case "backing_up":
    case "downloading":
    case "verifying":
    case "switching":
    case "migrating":
    case "health_checking":
      return "info";
    default:
      return "neutral";
  }
}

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
  const [applyConfirmOpen, setApplyConfirmOpen] = useState(false);
  const [preflight, setPreflight] = useState<UpdatePreflightReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function clearFeedback() {
    setNotice(null);
    setError(null);
  }

  const refreshOverview = useCallback(async () => {
    const res = await fetch("/api/v1/admin/updates", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { overview?: UpdateOverview };
      if (json.overview) setOverview(json.overview);
    }
  }, []);

  const handleUpdateRealtime = useCallback(
    (evt: IncomingStreamEvent) => {
      if (evt.kind !== "admin.update_run_changed") return;
      void refreshOverview();
    },
    [refreshOverview]
  );

  useRealtimeStream({
    url: "/api/v1/notifications/stream?includeAdmin=1",
    eventKinds: ["admin.update_run_changed"],
    onEvent: handleUpdateRealtime,
    onFallbackPoll: refreshOverview,
  });

  async function executeApplyUpdate() {
    if (!overview.latestManifest) return;
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/updates/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetVersion: overview.latestManifest.version,
          reason: applyReason,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        run?: { publicId: string };
        overview?: UpdateOverview;
        error?: { message?: string };
      };
      if (!res.ok || !json.run) {
        const msg = json.error?.message ?? "触发在线升级失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      if (json.overview) setOverview(json.overview);
      setApplyReason("");
      setApplyConfirmOpen(false);
      const msg = `在线升级任务 #${json.run.publicId} 已进入隔离更新执行队列。`;
      setNotice(msg);
      toast.success("已提交在线升级任务");
      await refreshOverview();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 text-xs">
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert variant="success" className="text-xs">
          {notice}
        </Alert>
      ) : null}

      {overview.maintenanceState.enabled ? (
        <Alert variant="warning" title="受控维护模式生效中" className="text-xs">
          {overview.maintenanceState.reason || "系统更新执行中"}（任务 #
          {overview.maintenanceState.runPublicId ?? "-"}）
        </Alert>
      ) : null}

      {/* 高敏密码重验证卡片 */}
      <Card variant="sunken" className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
              高敏管理员身份重验证（升级触发与预览通道切换必需）
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--hp-text-muted)]">
              在线升级由与 Web 完全隔离的独立特权 Updater 执行进程受理，Web 进程严禁直接调用 Shell 或 Docker。
            </p>
          </div>
          <Badge variant={reauthenticated ? "success" : "warning"}>
            {reauthenticated ? "已重验证（当前会话可触发升级）" : "未重验证"}
          </Badge>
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
                toast.success("重验证成功");
              } finally {
                setBusy(false);
              }
            }}
            className="flex flex-wrap gap-2"
          >
            <Input
              type="password"
              size="sm"
              required
              placeholder="输入当前管理员登录密码"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              className="w-64"
            />
            <Button type="submit" size="sm" loading={busy}>
              确认重验证
            </Button>
          </form>
        ) : null}
      </Card>

      {/* 版本总览与手动检测 */}
      <StatisticsPanel
        items={[
          {
            label: "当前安装版本",
            value: <span className="font-mono">{overview.currentVersion}</span>,
          },
          {
            label: "最新检测到版本",
            value: (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono">{overview.latestManifest?.version ?? "未检测到"}</span>
                {overview.hasUpdateAvailable ? <Badge variant="success">发现可用更新</Badge> : null}
              </div>
            ),
          },
          {
            label: "更新通道 / 自动检测",
            value: (
              <span className="text-sm font-medium">
                {formatUpdateChannel(overview.settings.channel)} ·{" "}
                {overview.settings.autoCheckEnabled
                  ? `每 ${overview.settings.checkIntervalHours} 小时自动检测`
                  : "已关闭自动检测"}
              </span>
            ),
            hint: `上次检测：${
              overview.settings.lastCheckedAt
                ? `${formatDateTimeCn(overview.settings.lastCheckedAt)} UTC（${
                    overview.settings.lastCheckStatus === "ok"
                      ? "成功"
                      : overview.settings.lastCheckStatus === "error"
                        ? "失败"
                        : overview.settings.lastCheckStatus
                  }）`
                : "从未检测"
            }`,
          },
          {
            label: "最近一次更新备份",
            value: (
              <span className="block break-all font-mono text-xs font-medium">
                {overview.lastSuccessfulBackup
                  ? overview.lastSuccessfulBackup.backupPath
                  : "暂无在线更新备份记录"}
              </span>
            ),
            hint: overview.lastSuccessfulBackup
              ? `${formatDateTimeCn(overview.lastSuccessfulBackup.at)} UTC`
              : undefined,
          },
        ]}
      />

      {/* 手动检查更新与通道设置 */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>更新源检测与通道设置（定时拉取 · 零业务数据上报）</CardTitle>
            <CardDescription>
              更新检测默认每 12 小时执行一次，遇到远端不可达将指数退避重试，绝不影响社区正常访问。
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            loading={busy}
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
                    typeof json.error === "string" ? json.error : json.error?.message;
                  setError(errMsg ?? "手动检查更新失败");
                  return;
                }
                if (json.status === "error") {
                  setError(
                    `检查更新异常：${
                      typeof json.error === "string" ? json.error : "远端不可达或验签失败"
                    }`
                  );
                  return;
                }
                const msg = `更新检查完成，状态：${json.status}`;
                setNotice(msg);
                toast.success(msg);
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
          >
            立即检查更新
          </Button>
        </CardHeader>

        <CardContent className="space-y-3">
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
                    confirmPreviewChannel:
                      channelInput === "preview" ? confirmPreview : undefined,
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
                toast.success("更新通道配置已保存");
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            <FormField label="官方更新清单地址（仅支持公网 HTTPS）">
              <Input
                type="url"
                size="sm"
                placeholder="https://releases.hellopit.invalid/manifest.json"
                value={manifestUrlInput}
                onChange={(e) => setManifestUrlInput(e.target.value)}
                className="font-mono"
              />
            </FormField>

            <FormField label="更新通道（预览测试通道默认关闭）">
              <NativeSelect
                selectSize="sm"
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value as "stable" | "preview")}
              >
                <option value="stable">稳定通道（推荐）</option>
                <option value="preview">预览测试通道（须显式确认）</option>
              </NativeSelect>
            </FormField>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--hp-text-secondary)]">
              <Checkbox
                checked={autoCheckInput}
                onCheckedChange={(v) => setAutoCheckInput(v === true)}
              />
              <span>启用每 12 小时自动后台检查更新</span>
            </label>

            {channelInput === "preview" ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--hp-warning-fg)]">
                <Checkbox
                  checked={confirmPreview}
                  onCheckedChange={(v) => setConfirmPreview(v === true)}
                />
                <span>我已了解并同意启用预览测试通道（高敏操作需密码重验证）</span>
              </label>
            ) : null}

            <div className="sm:col-span-2">
              <Button type="submit" variant="outline" size="sm" loading={busy}>
                保存更新通道配置
              </Button>
            </div>
          </form>

          {overview.settings.lastCheckError ? (
            <Alert variant="error" className="text-[11px]">
              最近检查异常（连续失败 {overview.settings.consecutiveFailures} 次）：
              {overview.settings.lastCheckError}
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {/* 新版本详情、完整性校验、预检与升级执行 */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>更新包完整性校验、迁移说明与受控在线升级</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={busy}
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
                const msg = json.preflight.passed
                  ? "升级前置兼容性与磁盘健康检查全部通过"
                  : "部分前置检查未通过，请排查";
                setNotice(msg);
              } finally {
                setBusy(false);
              }
            }}
          >
            执行兼容性预检
          </Button>
        </CardHeader>

        <CardContent className="space-y-3">
          {overview.latestManifest ? (
            <Card variant="sunken" className="space-y-2 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-[var(--hp-text-primary)]">
                  目标版本：{overview.latestManifest.version}
                </span>
                <Badge variant="neutral">通道：{formatUpdateChannel(overview.latestManifest.channel)}</Badge>
                <Badge variant="warning">安全等级：{formatUpdateSeverity(overview.latestManifest.securitySeverity)}</Badge>
                <Badge variant={overview.signatureValidForCachedManifest ? "success" : "danger"}>
                  {overview.signatureValidForCachedManifest
                    ? `Ed25519 数字签名有效 (${overview.latestManifest.keyId})`
                    : "签名校验未通过"}
                </Badge>
              </div>
              <div className="text-[11px] text-[var(--hp-text-secondary)]">
                发布日期：{overview.latestManifest.releaseDate} · 最低基线：
                {overview.latestManifest.minimumSupportedVersion} · 数据库迁移要求：
                {overview.latestManifest.migrationInfo.hasSchemaChanges
                  ? `有增量迁移（仅兼容扩展=${
                      overview.latestManifest.migrationInfo.expandContractOnly ? "是" : "否"
                    }；要求库版本 ${overview.latestManifest.requiredDatabaseVersion}）`
                  : "无结构迁移"}
              </div>
              <div className="break-all font-mono text-[10px] text-[var(--hp-text-muted)]">
                制品校验摘要（SHA-256）：{overview.latestManifest.artifactSha256} · 镜像摘要：{" "}
                {overview.latestManifest.dockerImageDigest}
              </div>
              <div className="whitespace-pre-wrap rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-2.5 text-[11px] text-[var(--hp-text-primary)]">
                {overview.latestManifest.releaseNotes}
              </div>
            </Card>
          ) : (
            <EmptyState
              compact
              title="暂无缓存的更新清单"
              description="请先配置清单地址并点击「立即检查更新」。"
            />
          )}

          {preflight ? (
            <Alert
              variant={preflight.passed ? "success" : "error"}
              title={`预检结论：${
                preflight.passed ? "通过，允许提交在线升级任务" : "阻断，存在未满足前置条件"
              }`}
              className="text-[11px]"
            >
              <div className="mt-1 space-y-0.5">
                {Object.entries(preflight.checks).map(([k, v]) => (
                  <div key={k}>
                    • {k}: {v.ok ? "OK" : "FAIL"} — {v.detail}
                  </div>
                ))}
              </div>
            </Alert>
          ) : null}

          {overview.hasUpdateAvailable && overview.latestManifest ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--hp-divider)] pt-3">
              <Input
                type="text"
                size="sm"
                placeholder="升级变更备注（可选，记入不可篡改审计日志）"
                value={applyReason}
                onChange={(e) => setApplyReason(e.target.value)}
                className="flex-1 min-w-[200px]"
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() => setApplyConfirmOpen(true)}
              >
                执行受控在线升级至 {overview.latestManifest.version}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* 历史升级记录与失败恢复详情 */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <CardTitle>{`历史升级记录与失败恢复状态（${overview.recentRuns.length}）`}</CardTitle>
          <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void refreshOverview()}>
            刷新进度
          </Button>
        </CardHeader>
        <CardContent>
          {overview.recentRuns.length === 0 ? (
            <EmptyState compact title="暂无升级记录" description="暂无在线升级执行记录。" />
          ) : (
            <div className="space-y-2.5">
              {overview.recentRuns.map((run) => (
                <Card key={run.publicId} className="p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono font-semibold text-[var(--hp-text-primary)]">
                        #{run.publicId}
                      </span>
                      <span className="text-[var(--hp-text-secondary)]">
                        {run.fromVersion} → {run.toVersion} ({run.channel})
                      </span>
                      <StatusIndicator
                        tone={getRunStatusTone(run.status)}
                        label={formatUpdateRunStatus(run.status)}
                      />
                    </div>
                    <span className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
                      {formatDateTimeCn(run.createdAt)} UTC
                    </span>
                  </div>
                  {run.backupPath ? (
                    <div className="mt-1.5 break-all font-mono text-[10px] text-[var(--hp-text-muted)]">
                      备份位置：{run.backupPath} · 验签：{run.signatureVerified ? "通过" : "未通过"} · 校验和：
                      {run.checksumVerified ? "通过" : "未通过"}
                    </div>
                  ) : null}
                  {run.errorMessage ? (
                    <p className="mt-1 text-[11px] text-[var(--hp-error-fg)]">
                      失败原因：{run.errorMessage}
                    </p>
                  ) : null}
                  {run.stepLogs.length > 0 ? (
                    <ul className="mt-2 space-y-0.5 border-t border-[var(--hp-divider)] pt-1.5 font-mono text-[10px] text-[var(--hp-text-muted)]">
                      {run.stepLogs.map((entry, idx) => (
                        <li key={`${run.publicId}-${idx}`}>
                          [{entry.status.toUpperCase()}] {entry.step}: {entry.detail}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </Card>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={applyConfirmOpen}
        onOpenChange={setApplyConfirmOpen}
        title={`确认执行在线升级至 ${overview.latestManifest?.version ?? ""}`}
        description="系统将自动开启受控维护模式、执行数据库备份与两阶段迁移并切换进程。如健康检查失败将触发自动回滚。"
        confirmText="确认触发升级"
        loading={busy}
        onConfirm={executeApplyUpdate}
      />
    </div>
  );
}
