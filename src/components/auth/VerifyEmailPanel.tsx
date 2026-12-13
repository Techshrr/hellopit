"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { zhCN } from "@/shared/copy/zh-CN";

export interface VerifyEmailPanelProps {
  token?: string;
  viewerState: "anonymous" | "unverified" | "verified";
}

export function VerifyEmailPanel({ token, viewerState }: VerifyEmailPanelProps) {
  const router = useRouter();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleConfirmToken() {
    if (!token) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/v1/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        user?: { trustLevel: number };
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "邮箱验证失败，请确认链接是否过期");
        return;
      }

      const tl = payload.user?.trustLevel ?? 0;
      setStatusMessage(`邮箱验证成功，您已成为正式 Member（初始等级 TL${tl}）。`);
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setBusy(true);
    setError(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/v1/auth/verify-email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });

      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "发送失败，请稍后重试");
        return;
      }

      setStatusMessage(payload.message ?? "验证邮件已重新发送，请注意查收。");
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    setError(null);

    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      router.push("/");
      router.refresh();
    } catch {
      setError("退出登录失败，请稍后重试");
    } finally {
      setBusy(false);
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

      {statusMessage ? (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {statusMessage}
        </div>
      ) : null}

      {token ? (
        <div className="space-y-3 rounded border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-800/50">
          <p className="text-xs text-neutral-700 dark:text-neutral-300">
            请点击下方按钮完成邮箱激活；为防止邮件安全网关自动预抓取失效，直接打开本页不会消耗您的验证链接。
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirmToken}
            className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {busy ? "验证中..." : zhCN.auth.verifyConfirmButton}
          </button>
        </div>
      ) : viewerState === "verified" ? (
        <div className="space-y-3 text-xs text-neutral-600 dark:text-neutral-300">
          <p>您的账户已完成邮箱验证。</p>
          <div className="flex gap-3">
            <Link href="/" className="underline">
              返回首页
            </Link>
            <Link href="/settings" className="underline">
              进入个人中心
            </Link>
          </div>
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          请查收注册邮箱中的验证链接。在完成邮箱验证前，您仍可以按匿名访客身份浏览公开内容，但无法进入个人账户中心或执行发言与互动操作。
        </p>
      )}

      {viewerState === "unverified" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          <button
            type="button"
            disabled={busy}
            onClick={handleResend}
            className="rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            {zhCN.auth.resendVerifyButton}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleLogout}
            className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-900/50 dark:text-red-300 dark:hover:bg-red-950/30"
          >
            {zhCN.auth.logoutButton}
          </button>
        </div>
      ) : null}
    </div>
  );
}
