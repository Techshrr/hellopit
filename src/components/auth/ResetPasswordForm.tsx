"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { zhCN } from "@/shared/copy/zh-CN";

export function ResetPasswordForm({ initialToken }: { initialToken?: string }) {
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isConfirmMode = Boolean(initialToken);

  async function handleRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/v1/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "申请失败，请稍后重试");
        return;
      }

      setNotice(payload.message ?? "如果该邮箱符合条件，重置邮件已发送。");
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/v1/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: initialToken, newPassword }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "重置失败，请确认链接是否有效");
        return;
      }

      setNotice("密码已更新，所有历史会话均已失效，请使用新密码重新登录。");
      setNewPassword("");
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {notice}
        </div>
      ) : null}

      {isConfirmMode ? (
        <form onSubmit={handleConfirm} className="space-y-4">
          <div>
            <label htmlFor="reset-new-password" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
              {zhCN.auth.newPasswordLabel}
            </label>
            <input
              id="reset-new-password"
              name="newPassword"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {submitting ? "提交中..." : zhCN.auth.submitResetConfirm}
          </button>
        </form>
      ) : (
        <form onSubmit={handleRequest} className="space-y-4">
          <div>
            <label htmlFor="reset-email" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
              {zhCN.auth.emailLabel}
            </label>
            <input
              id="reset-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {submitting ? "发送中..." : zhCN.auth.submitResetRequest}
          </button>
        </form>
      )}

      <div className="text-right text-xs text-neutral-600 dark:text-neutral-400">
        <Link href="/login" className="hover:underline">
          {zhCN.auth.goToLogin}
        </Link>
      </div>
    </div>
  );
}
