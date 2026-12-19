"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Laptop, Smartphone, Tablet, Terminal } from "lucide-react";
import { Alert, Badge, Button, Card, ConfirmDialog, List, ListItem, toast } from "@/components/ui";
import type { SessionInfo } from "@/modules/identity";
import { formatExactTimeTitleCn, formatRelativeTimeCn } from "@/shared/copy/time";
import { parseUserAgentSummary } from "@/shared/copy/user-agent";
import { zhCN } from "@/shared/copy/zh-CN";

function DeviceIcon({ deviceLabel }: { deviceLabel: string }) {
  if (deviceLabel.includes("手机")) {
    return <Smartphone className="h-4 w-4 text-[var(--hp-text-muted)]" aria-hidden="true" />;
  }
  if (deviceLabel.includes("平板")) {
    return <Tablet className="h-4 w-4 text-[var(--hp-text-muted)]" aria-hidden="true" />;
  }
  if (deviceLabel.includes("命令行")) {
    return <Terminal className="h-4 w-4 text-[var(--hp-text-muted)]" aria-hidden="true" />;
  }
  return <Laptop className="h-4 w-4 text-[var(--hp-text-muted)]" aria-hidden="true" />;
}

/**
 * 「登录设备」管理面板：
 * 将原始 User-Agent 解析为易于理解的「设备 · 系统 · 浏览器」，并展示直观相对活跃时间。
 */
export function SettingsSessionsPanel({
  initialSessions,
}: {
  initialSessions: SessionInfo[];
}) {
  const router = useRouter();
  const [sessions, setSessions] = useState(initialSessions);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    publicId: string;
    label: string;
    isCurrent: boolean;
  } | null>(null);

  async function handleRevokeSession(publicId: string, isCurrent: boolean) {
    setBusyId(publicId);
    setError(null);
    try {
      const response = await fetch(`/api/v1/auth/sessions/${encodeURIComponent(publicId)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setError("下线该设备失败，请稍后重试");
        return;
      }
      setConfirmTarget(null);
      if (isCurrent) {
        toast.success("已退出当前设备");
        router.push("/");
        router.refresh();
        return;
      }
      toast.success("已下线指定设备");
      setSessions((prev) => prev.filter((item) => item.publicId !== publicId));
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusyId(null);
    }
  }

  async function handleLogout() {
    setBusyId("__logout__");
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      router.push("/");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[var(--hp-text-muted)] tabular-nums">
          当前共有 {sessions.length} 台设备处于登录状态，若发现陌生设备请立即下线。
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={busyId === "__logout__"}
          disabled={busyId !== null}
          onClick={handleLogout}
        >
          {zhCN.auth.logoutButton}
        </Button>
      </div>

      <Card>
        <List>
          {sessions.map((session) => {
            const parsed = parseUserAgentSummary(session.userAgent);
            const relativeSeen = formatRelativeTimeCn(session.lastSeenAt);
            const exactSeen = formatExactTimeTitleCn(session.lastSeenAt);
            return (
              <ListItem
                key={session.publicId}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]">
                    <DeviceIcon deviceLabel={parsed.deviceLabel} />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--hp-text-primary)]">
                      <span>{parsed.displayText}</span>
                      {session.isCurrent ? <Badge variant="success">当前设备</Badge> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[var(--hp-text-muted)]">
                      <span>IP：{session.ipAddress ?? "未知网络"}</span>
                      <span title={exactSeen}>最近活动：{relativeSeen}</span>
                    </div>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={busyId !== null}
                  onClick={() =>
                    setConfirmTarget({
                      publicId: session.publicId,
                      label: parsed.displayText,
                      isCurrent: session.isCurrent,
                    })
                  }
                  className="shrink-0 text-[var(--hp-error-fg)] hover:text-[var(--hp-error-fg)]"
                >
                  {session.isCurrent ? "退出当前设备" : "退出此设备"}
                </Button>
              </ListItem>
            );
          })}
        </List>
      </Card>

      <ConfirmDialog
        open={confirmTarget !== null}
        onOpenChange={(next) => !next && setConfirmTarget(null)}
        title={confirmTarget?.isCurrent ? "确认退出当前设备" : "确认下线该设备"}
        description={
          confirmTarget?.isCurrent
            ? "退出后需要重新登录才可继续访问账户功能。"
            : `下线「${confirmTarget?.label ?? "该设备"}」后，对应浏览器将立即退出登录。`
        }
        confirmText={confirmTarget?.isCurrent ? "确认退出" : "确认下线"}
        destructive
        loading={confirmTarget !== null && busyId === confirmTarget.publicId}
        onConfirm={() =>
          confirmTarget
            ? handleRevokeSession(confirmTarget.publicId, confirmTarget.isCurrent)
            : undefined
        }
      />
    </div>
  );
}
