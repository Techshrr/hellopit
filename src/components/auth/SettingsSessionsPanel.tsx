"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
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
      if (isCurrent) {
        router.push("/");
        router.refresh();
        return;
      }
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
    <div className="space-y-3">
      {error ? (
        <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      ) : null}

      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
          活跃登录会话（{sessions.length}）
        </h2>
        <button
          type="button"
          onClick={handleLogout}
          disabled={busyId !== null}
          className="rounded border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          {zhCN.auth.logoutButton}
        </button>
      </div>

      <div className="divide-y divide-neutral-100 rounded border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
        {sessions.map((session) => (
          <div
            key={session.publicId}
            className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-medium text-neutral-800 dark:text-neutral-200">
                <span>{session.publicId}</span>
                {session.isCurrent ? (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
                    当前设备
                  </span>
                ) : null}
              </div>
              <div className="truncate text-neutral-500 dark:text-neutral-400">
                IP: {session.ipAddress ?? "未知"} · UA: {session.userAgent ?? "未知"}
              </div>
            </div>
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => handleRevokeSession(session.publicId, session.isCurrent)}
              className="shrink-0 rounded border border-red-200 px-2 py-1 text-[11px] text-red-700 hover:bg-red-50 dark:border-red-900/50 dark:text-red-300 dark:hover:bg-red-950/30"
            >
              吊销
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
