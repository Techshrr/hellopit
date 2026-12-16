"use client";

import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  GitHubBrandIcon,
  GoogleBrandIcon,
  PasswordInput,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";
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
  const [confirmUnbind, setConfirmUnbind] = useState<"password" | "github" | "google" | null>(null);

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
      const msg = "已完成身份重验证（5 分钟内有效）";
      setNotice(msg);
      toast.success(msg);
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
      toast.success("登录密码已更新");
      await refreshSummary();
    } finally {
      setBusy(false);
    }
  }

  async function executeUnbind(target: "password" | "github" | "google") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const endpoint =
        target === "password"
          ? "/api/v1/auth/credentials/password"
          : target === "google"
            ? "/api/v1/auth/credentials/google"
            : "/api/v1/auth/credentials/github";
      const res = await fetch(endpoint, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg =
          data.error?.message ??
          (target === "password"
            ? "解绑密码失败"
            : target === "google"
              ? "解绑 Google 失败"
              : "解绑 GitHub 失败");
        setError(msg);
        toast.error(msg);
        return;
      }
      const msg =
        target === "password"
          ? "已移除密码登录凭据"
          : target === "google"
            ? "已解绑 Google 登录凭据"
            : "已解绑 GitHub 登录凭据";
      setNotice(msg);
      toast.success(msg);
      setConfirmUnbind(null);
      await refreshSummary();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 border-t border-[var(--hp-divider)] pt-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
          多方式登录凭据与安全绑定
        </h2>
        <Badge variant={summary.reauthenticated ? "success" : "neutral"}>
          {summary.reauthenticated ? "近期已确认密码" : "变更前需先确认身份"}
        </Badge>
      </div>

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

      {!summary.reauthenticated ? (
        <Card variant="sunken" className="p-3.5 text-xs">
          <p className="mb-2.5 text-[var(--hp-text-secondary)]">
            修改、绑定或解绑登录方式前，请先重新验证身份：
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {summary.hasPassword ? (
              <form onSubmit={handleReauth} className="flex flex-1 items-center gap-2">
                <PasswordInput
                  size="sm"
                  required
                  placeholder="输入当前密码完成重验证"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="flex-1"
                />
                <Button type="submit" size="sm" loading={busy}>
                  验证密码
                </Button>
              </form>
            ) : null}
            {summary.github?.connected ? (
              <a
                href="/api/v1/auth/github/start?intent=reauth"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <GitHubBrandIcon size={14} />
                <span>GitHub 重验证</span>
              </a>
            ) : null}
            {summary.google?.connected ? (
              <a
                href="/api/v1/auth/google/start?intent=reauth"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <GoogleBrandIcon size={14} />
                <span>Google 重验证</span>
              </a>
            ) : null}
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card className="p-4 text-xs space-y-2.5">
          <div className="flex items-center justify-between font-medium text-[var(--hp-text-primary)]">
            <span className="inline-flex items-center gap-1.5">
              <GitHubBrandIcon size={14} />
              <span>GitHub OAuth</span>
            </span>
            <span className="text-[var(--hp-text-muted)]">
              {summary.github?.connected ? `@${summary.github.login ?? "已绑定"}` : "未绑定"}
            </span>
          </div>
          <div>
            {summary.github?.connected ? (
              <Button
                type="button"
                variant="destructive"
                size="xs"
                disabled={busy}
                onClick={() => setConfirmUnbind("github")}
              >
                解绑 GitHub
              </Button>
            ) : (
              <a
                href="/api/v1/auth/github/start?intent=bind"
                className={cn(buttonVariants({ variant: "outline", size: "xs" }))}
              >
                绑定 GitHub 账号
              </a>
            )}
          </div>
        </Card>

        <Card className="p-4 text-xs space-y-2.5">
          <div className="flex items-center justify-between font-medium text-[var(--hp-text-primary)]">
            <span className="inline-flex items-center gap-1.5">
              <GoogleBrandIcon size={14} />
              <span>Google 登录</span>
            </span>
            <span className="truncate max-w-[140px] text-[var(--hp-text-muted)]">
              {summary.google?.connected
                ? summary.google.email ?? summary.google.login ?? "已绑定"
                : "未绑定"}
            </span>
          </div>
          <div>
            {summary.google?.connected ? (
              <Button
                type="button"
                variant="destructive"
                size="xs"
                disabled={busy}
                onClick={() => setConfirmUnbind("google")}
              >
                解绑 Google
              </Button>
            ) : (
              <a
                href="/api/v1/auth/google/start?intent=bind"
                className={cn(buttonVariants({ variant: "outline", size: "xs" }))}
              >
                绑定 Google 账号
              </a>
            )}
          </div>
        </Card>

        <Card className="p-4 text-xs space-y-3 sm:col-span-2">
          <div className="flex items-center justify-between font-medium text-[var(--hp-text-primary)]">
            <span>密码登录</span>
            <span className="text-[var(--hp-text-muted)]">
              {summary.hasPassword ? "已设置" : "未设置"}
            </span>
          </div>
          <form onSubmit={handleSetPassword} className="flex flex-wrap items-center gap-2">
            <PasswordInput
              size="sm"
              required
              minLength={8}
              placeholder={summary.hasPassword ? "输入新密码（至少 8 位）" : "设置初始登录密码（至少 8 位）"}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="min-w-[220px] flex-1"
            />
            <div className="flex shrink-0 items-center gap-2">
              <Button type="submit" size="sm" disabled={busy}>
                {summary.hasPassword ? "更新密码" : "设置密码"}
              </Button>
              {summary.hasPassword ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmUnbind("password")}
                >
                  移除密码
                </Button>
              ) : null}
            </div>
          </form>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmUnbind !== null}
        onOpenChange={(next) => !next && setConfirmUnbind(null)}
        title={
          confirmUnbind === "github"
            ? "确认解绑 GitHub 账号"
            : confirmUnbind === "google"
              ? "确认解绑 Google 账号"
              : "确认移除密码登录凭据"
        }
        description="解绑前请确保您至少保留另外一种有效登录方式，否则可能无法继续登录该账号。"
        confirmText="确认解绑"
        destructive
        loading={busy}
        onConfirm={() => (confirmUnbind ? executeUnbind(confirmUnbind) : undefined)}
      />
    </div>
  );
}
