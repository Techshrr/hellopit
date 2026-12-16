"use client";

import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  GitHubBrandIcon,
  GoogleBrandIcon,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { AccountCredentialsSummary } from "@/modules/identity";
import { SettingsReauthBanner } from "./SettingsReauthBanner";

export interface SettingsConnectionsPanelProps {
  initialSummary: AccountCredentialsSummary;
}

/**
 * 「登录方式」面板：
 * 统一管理 GitHub、Google 第三方授权登录的绑定与解绑，去除晦涩工程术语。
 */
export function SettingsConnectionsPanel({ initialSummary }: SettingsConnectionsPanelProps) {
  const [summary, setSummary] = useState(initialSummary);
  const [confirmUnbind, setConfirmUnbind] = useState<"github" | "google" | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshSummary() {
    const res = await fetch("/api/v1/auth/credentials");
    if (res.ok) {
      setSummary((await res.json()) as AccountCredentialsSummary);
    }
  }

  async function executeUnbind(target: "github" | "google") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const endpoint =
        target === "google"
          ? "/api/v1/auth/credentials/google"
          : "/api/v1/auth/credentials/github";
      const res = await fetch(endpoint, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg =
          data.error?.message ??
          (target === "google" ? "解绑 Google 账号失败" : "解绑 GitHub 账号失败");
        setError(msg);
        toast.error(msg);
        return;
      }
      const msg =
        target === "google" ? "已解除 Google 登录绑定" : "已解除 GitHub 登录绑定";
      setNotice(msg);
      toast.success(msg);
      setConfirmUnbind(null);
      await refreshSummary();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <SettingsReauthBanner
        summary={summary}
        onReauthenticated={refreshSummary}
        promptText="绑定或解绑第三方登录方式前，请先确认您的当前身份："
      />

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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card className="flex flex-col justify-between gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]">
                <GitHubBrandIcon size={18} />
              </span>
              <div>
                <div className="text-sm font-semibold text-[var(--hp-text-primary)]">GitHub</div>
                <div className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
                  {summary.github?.connected
                    ? `已关联 @${summary.github.login ?? "GitHub 账号"}`
                    : "尚未绑定，可用于快捷登录"}
                </div>
              </div>
            </div>
            <Badge variant={summary.github?.connected ? "success" : "neutral"}>
              {summary.github?.connected ? "已绑定" : "未绑定"}
            </Badge>
          </div>

          <div>
            {summary.github?.connected ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmUnbind("github")}
                className="text-[var(--hp-error-fg)] hover:text-[var(--hp-error-fg)]"
              >
                解除绑定
              </Button>
            ) : (
              <a
                href="/api/v1/auth/github/start?intent=bind"
                className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
              >
                绑定 GitHub 账号
              </a>
            )}
          </div>
        </Card>

        <Card className="flex flex-col justify-between gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]">
                <GoogleBrandIcon size={18} />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--hp-text-primary)]">Google</div>
                <div className="mt-0.5 truncate text-xs text-[var(--hp-text-muted)]">
                  {summary.google?.connected
                    ? summary.google.email ?? summary.google.login ?? "已关联 Google 账号"
                    : "尚未绑定，可用于快捷登录"}
                </div>
              </div>
            </div>
            <Badge variant={summary.google?.connected ? "success" : "neutral"}>
              {summary.google?.connected ? "已绑定" : "未绑定"}
            </Badge>
          </div>

          <div>
            {summary.google?.connected ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmUnbind("google")}
                className="text-[var(--hp-error-fg)] hover:text-[var(--hp-error-fg)]"
              >
                解除绑定
              </Button>
            ) : (
              <a
                href="/api/v1/auth/google/start?intent=bind"
                className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
              >
                绑定 Google 账号
              </a>
            )}
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmUnbind !== null}
        onOpenChange={(next) => !next && setConfirmUnbind(null)}
        title={confirmUnbind === "github" ? "确认解除 GitHub 绑定" : "确认解除 Google 绑定"}
        description="解绑前请确保您至少保留另外一种有效登录方式（如登录密码或其他已绑定账号），以免无法登录。"
        confirmText="确认解除"
        destructive
        loading={busy}
        onConfirm={() => (confirmUnbind ? executeUnbind(confirmUnbind) : undefined)}
      />
    </div>
  );
}
