"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function SettingsLifecyclePanel({
  currentUsername,
  cooldownDays,
}: {
  currentUsername: string;
  cooldownDays: number;
}) {
  const router = useRouter();
  const [newEmail, setNewEmail] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/email-change/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "换绑申请失败");
        return;
      }
      setNewEmail("");
      setNotice(data.message ?? "验证邮件已发送至新邮箱");
    } finally {
      setBusy(false);
    }
  }

  async function handleUsernameChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/username", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newUsername }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        username?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "修改用户名失败");
        return;
      }
      setNewUsername("");
      setNotice(`用户名已变更为 ${data.username}，旧主页链接将自动重定向。`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmDeleteText.trim() !== currentUsername) {
      setError(`请输入当前用户名 "${currentUsername}" 以确认注销`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "账号注销失败，请先完成身份重验证");
        return;
      }
      router.push("/");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 border-t border-neutral-100 pt-4 dark:border-neutral-800">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
          账号生命周期与资料管理
        </h2>
        <Link
          href={`/u/${encodeURIComponent(currentUsername)}`}
          className="text-xs text-neutral-600 underline hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
        >
          查看公开主页
        </Link>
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <form
          onSubmit={handleEmailChange}
          className="space-y-2 rounded border border-neutral-200 p-3 text-xs dark:border-neutral-800"
        >
          <div className="font-medium">更换绑定邮箱（须先重验证）</div>
          <p className="text-neutral-500 dark:text-neutral-400">
            新邮箱验证确认前，原邮箱及当前登录状态保持有效。
          </p>
          <div className="flex gap-1.5">
            <input
              type="email"
              required
              placeholder="输入新邮箱地址"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="h-7 min-w-0 flex-1 rounded border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-7 shrink-0 rounded bg-neutral-900 px-2.5 text-[11px] text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              发送验证
            </button>
          </div>
        </form>

        <form
          onSubmit={handleUsernameChange}
          className="space-y-2 rounded border border-neutral-200 p-3 text-xs dark:border-neutral-800"
        >
          <div className="font-medium">修改用户名（冷却期 {cooldownDays} 天）</div>
          <p className="text-neutral-500 dark:text-neutral-400">
            3–20 位 ASCII 字母、数字或下划线；旧用户名保留重定向别名。
          </p>
          <div className="flex gap-1.5">
            <input
              type="text"
              required
              minLength={3}
              maxLength={20}
              pattern="[A-Za-z0-9_]{3,20}"
              placeholder="输入新用户名"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="h-7 min-w-0 flex-1 rounded border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-7 shrink-0 rounded bg-neutral-900 px-2.5 text-[11px] text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              修改
            </button>
          </div>
        </form>
      </div>

      <form
        onSubmit={handleDeleteAccount}
        className="space-y-2 rounded border border-red-200 bg-red-50/40 p-3 text-xs dark:border-red-900/50 dark:bg-red-950/20"
      >
        <div className="font-medium text-red-700 dark:text-red-300">
          注销账户（高风险不可逆操作 · 须先完成重验证）
        </div>
        <p className="text-neutral-600 dark:text-neutral-400">
          注销后将立即吊销全部登录会话并匿名化身份；原邮箱可重新验证注册，但原用户名（{currentUsername}）与历史别名将永久保留以防冒用。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder={`输入 ${currentUsername} 确认注销`}
            value={confirmDeleteText}
            onChange={(e) => setConfirmDeleteText(e.target.value)}
            className="h-7 min-w-[180px] flex-1 rounded border border-red-200 bg-white px-2 text-xs dark:border-red-900/50 dark:bg-neutral-900"
          />
          <button
            type="submit"
            disabled={busy}
            className="h-7 rounded border border-red-300 bg-red-600 px-3 text-[11px] font-medium text-white hover:bg-red-700 disabled:opacity-60"
          >
            确认永久注销
          </button>
        </div>
      </form>
    </div>
  );
}
