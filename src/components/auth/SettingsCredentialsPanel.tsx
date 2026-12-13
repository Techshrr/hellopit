"use client";

import { useState, type FormEvent } from "react";
import type { AccountCredentialsSummary } from "@/modules/identity";

export function SettingsCredentialsPanel({
  initialSummary,
}: {
  initialSummary: AccountCredentialsSummary;
}) {
  const [summary, setSummary] = useState(initialSummary);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refreshSummary() {
    const res = await fetch("/api/v1/auth/credentials");
    if (res.ok) {
      const data = (await res.json()) as AccountCredentialsSummary;
      setSummary(data);
    }
  }

  async function handleReauth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/reauthenticate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "身份重验证失败");
        return;
      }
      setCurrentPassword("");
      setNotice("已完成身份重验证（5 分钟内有效）");
      await refreshSummary();
    } finally {
      setBusy(false);
    }
  }

  async function handleSetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/credentials/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "密码设置失败");
        return;
      }
      setNewPassword("");
      setNotice("登录密码已更新");
      await refreshSummary();
    } finally {
      setBusy(false);
    }
  }

  async function handleUnbindPassword() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/credentials/password", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "解绑密码失败");
        return;
      }
      setNotice("已移除密码登录凭据");
      await refreshSummary();
    } finally {
      setBusy(false);
    }
  }

  async function handleUnbindGitHub() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/credentials/github", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "解绑 GitHub 失败");
        return;
      }
      setNotice("已解绑 GitHub 登录凭据");
      await refreshSummary();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 border-t border-neutral-100 pt-4 dark:border-neutral-800">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
          双轨登录凭据与安全绑定
        </h2>
        <span
          className={`rounded px-2 py-0.5 text-[11px] font-medium ${
            summary.reauthenticated
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
              : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
          }`}
        >
          {summary.reauthenticated ? "近期已重验证" : "操作前需重验证"}
        </span>
      </div>

      {error ? (
        <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {notice}
        </div>
      ) : null}

      {!summary.reauthenticated ? (
        <div className="rounded border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-800/50">
          <p className="mb-2 text-xs text-neutral-600 dark:text-neutral-300">
            修改、绑定或解绑登录方式前，请先重新验证身份：
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {summary.hasPassword ? (
              <form onSubmit={handleReauth} className="flex flex-1 items-center gap-2">
                <input
                  type="password"
                  required
                  placeholder="输入当前密码完成重验证"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="h-8 flex-1 rounded border border-neutral-300 bg-white px-2.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-8 rounded bg-neutral-900 px-3 text-xs font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
                >
                  验证密码
                </button>
              </form>
            ) : null}
            {summary.github?.connected ? (
              <a
                href="/api/v1/auth/github/start?intent=reauth"
                className="inline-flex h-8 items-center rounded border border-neutral-300 bg-white px-3 text-xs text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
              >
                GitHub 重验证
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded border border-neutral-200 p-3 text-xs dark:border-neutral-800">
          <div className="flex items-center justify-between font-medium">
            <span>GitHub OAuth</span>
            <span className="text-neutral-500">
              {summary.github?.connected ? `@${summary.github.login ?? "已绑定"}` : "未绑定"}
            </span>
          </div>
          <div className="mt-2">
            {summary.github?.connected ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleUnbindGitHub}
                className="rounded border border-red-200 px-2.5 py-1 text-[11px] text-red-700 hover:bg-red-50 dark:border-red-900/50 dark:text-red-300"
              >
                解绑 GitHub
              </button>
            ) : (
              <a
                href="/api/v1/auth/github/start?intent=bind"
                className="inline-block rounded border border-neutral-300 px-2.5 py-1 text-[11px] text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200"
              >
                绑定 GitHub 账号
              </a>
            )}
          </div>
        </div>

        <div className="rounded border border-neutral-200 p-3 text-xs dark:border-neutral-800">
          <div className="flex items-center justify-between font-medium">
            <span>密码登录</span>
            <span className="text-neutral-500">{summary.hasPassword ? "已设置" : "未设置"}</span>
          </div>
          <form onSubmit={handleSetPassword} className="mt-2 flex items-center gap-1.5">
            <input
              type="password"
              required
              minLength={8}
              placeholder={summary.hasPassword ? "新密码（至少 8 位）" : "设置初始密码"}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-7 min-w-0 flex-1 rounded border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-7 shrink-0 rounded bg-neutral-900 px-2.5 text-[11px] text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              {summary.hasPassword ? "更新" : "设置"}
            </button>
            {summary.hasPassword ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleUnbindPassword}
                className="h-7 shrink-0 rounded border border-red-200 px-2 text-[11px] text-red-700 dark:border-red-900/50 dark:text-red-300"
              >
                移除
              </button>
            ) : null}
          </form>
        </div>
      </div>
    </div>
  );
}
