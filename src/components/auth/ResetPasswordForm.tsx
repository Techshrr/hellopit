"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { zhCN } from "@/shared/copy/zh-CN";

export function ResetPasswordForm({ initialToken }: { initialToken?: string }) {
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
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
        body: JSON.stringify({ email: email.trim() }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "发送失败，请稍后重试");
        return;
      }

      setNotice(payload.message ?? "如果该邮箱已绑定且在平台允许域内，重置指引邮件已发送。");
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

    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致，请核对后重试");
      return;
    }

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
        setError(payload.error?.message ?? "重置失败，请确认链接是否过期或已被使用");
        return;
      }

      setNotice("密码已成功更新，所有既有会话已自动注销，请使用新密码重新登录。");
      setNewPassword("");
      setConfirmPassword("");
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
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          {notice}
        </div>
      ) : null}

      {isConfirmMode ? (
        <form onSubmit={handleConfirm} className="space-y-4">
          <div>
            <label
              htmlFor="reset-new-password"
              className="block text-xs font-medium text-[var(--hp-text-secondary)]"
            >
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
              placeholder="至少 8 位字符"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="hp-input mt-1.5 h-10 px-3"
            />
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="block text-xs font-medium text-[var(--hp-text-secondary)]"
            >
              确认新密码
            </label>
            <input
              id="reset-confirm-password"
              name="confirmPassword"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder="请再次输入新密码"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="hp-input mt-1.5 h-10 px-3"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="hp-btn hp-btn-primary h-10 w-full text-sm"
          >
            {submitting ? "提交中..." : zhCN.auth.submitResetConfirm}
          </button>
        </form>
      ) : (
        <form onSubmit={handleRequest} className="space-y-4">
          <div>
            <label
              htmlFor="reset-email"
              className="block text-xs font-medium text-[var(--hp-text-secondary)]"
            >
              {zhCN.auth.emailLabel}
            </label>
            <input
              id="reset-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="hp-input mt-1.5 h-10 px-3"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="hp-btn hp-btn-primary h-10 w-full text-sm"
          >
            {submitting ? "发送中..." : zhCN.auth.submitResetRequest}
          </button>
        </form>
      )}

      <div className="flex items-center justify-between pt-1 text-xs text-[var(--hp-text-muted)]">
        <Link href="/login" className="text-[var(--hp-accent)] hover:underline">
          返回登录
        </Link>
        <Link href="/register" className="hover:text-[var(--hp-text)] hover:underline">
          注册新账号
        </Link>
      </div>
    </div>
  );
}
