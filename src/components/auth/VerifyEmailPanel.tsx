"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Card } from "@/components/ui";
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
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {statusMessage ? (
        <Alert variant="success" className="text-xs">
          {statusMessage}
        </Alert>
      ) : null}

      {token ? (
        <Card variant="sunken" className="space-y-3 p-3.5">
          <p className="text-xs leading-relaxed text-[var(--hp-text-secondary)]">
            请点击下方按钮完成邮箱激活；为防止邮件安全网关自动预抓取失效，直接打开本页不会消耗您的验证链接。
          </p>
          <Button type="button" size="lg" loading={busy} onClick={handleConfirmToken} className="w-full">
            {busy ? "验证中..." : zhCN.auth.verifyConfirmButton}
          </Button>
        </Card>
      ) : viewerState === "verified" ? (
        <div className="space-y-3 text-xs text-[var(--hp-text-secondary)]">
          <p>您的账户已完成邮箱验证。</p>
          <div className="flex gap-3">
            <Link href="/" className="text-[var(--hp-accent)] underline">
              返回首页
            </Link>
            <Link href="/settings" className="text-[var(--hp-accent)] underline">
              进入个人中心
            </Link>
          </div>
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-[var(--hp-text-secondary)]">
          请查收注册邮箱中的验证链接。在完成邮箱验证前，您仍可以按匿名访客身份浏览公开内容，但无法进入个人账户中心或执行发言与互动操作。
        </p>
      )}

      {viewerState === "unverified" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hp-divider)] pt-3">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={handleResend}>
            {zhCN.auth.resendVerifyButton}
          </Button>
          <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={handleLogout}>
            {zhCN.auth.logoutButton}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
