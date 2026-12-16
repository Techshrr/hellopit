"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, ConfirmDialog, List, ListItem, toast } from "@/components/ui";
import type { SessionInfo } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";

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
        setError("吊销会话失败，请稍后重试");
        return;
      }
      setConfirmTarget(null);
      if (isCurrent) {
        toast.success("已退出当前设备会话");
        router.push("/");
        router.refresh();
        return;
      }
      toast.success("已吊销指定登录会话");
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
    <div className="space-y-3 border-t border-[var(--hp-divider)] pt-4">
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wide text-[var(--hp-text-secondary)] tabular-nums">
          活跃登录会话（{sessions.length}）
        </h2>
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
          {sessions.map((session) => (
            <ListItem key={session.publicId} className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium text-[var(--hp-text-primary)]">
                  <span className="font-mono">{session.publicId}</span>
                  {session.isCurrent ? <Badge variant="success">当前设备</Badge> : null}
                </div>
                <div className="mt-0.5 truncate text-[var(--hp-text-muted)]">
                  IP: {session.ipAddress ?? "未知"} · UA: {session.userAgent ?? "未知"}
                </div>
              </div>
              <Button
                type="button"
                variant="destructive"
                size="xs"
                disabled={busyId !== null}
                onClick={() =>
                  setConfirmTarget({ publicId: session.publicId, isCurrent: session.isCurrent })
                }
              >
                吊销
              </Button>
            </ListItem>
          ))}
        </List>
      </Card>

      <ConfirmDialog
        open={confirmTarget !== null}
        onOpenChange={(next) => !next && setConfirmTarget(null)}
        title={confirmTarget?.isCurrent ? "确认退出当前设备会话" : "确认吊销该设备会话"}
        description={
          confirmTarget?.isCurrent
            ? "吊销当前会话后将立即退出登录，需要重新登录才能继续访问。"
            : "吊销后对应设备将立即下线，必须重新通过身份验证才可访问。"
        }
        confirmText="确认吊销"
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
