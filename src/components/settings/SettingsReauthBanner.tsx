"use client";

import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  GitHubBrandIcon,
  GoogleBrandIcon,
  PasswordInput,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { AccountCredentialsSummary } from "@/modules/identity";

export interface SettingsReauthBannerProps {
  summary: AccountCredentialsSummary;
  onReauthenticated?: () => Promise<void> | void;
  promptText?: string;
}

/**
 * 敏感操作前的身份重验证横幅：
 * 支持当前密码校验或 GitHub / Google 二次授权重验证（5 分钟内有效）。
 */
export function SettingsReauthBanner({
  summary,
  onReauthenticated,
  promptText = "进行密码修改、登录方式解绑或注销账号等敏感操作前，请先验证当前身份：",
}: SettingsReauthBannerProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
        setError(data.error?.message ?? "身份验证失败，请检查当前密码");
        return;
      }
      setCurrentPassword("");
      const msg = "已完成身份验证（5 分钟内有效）";
      setNotice(msg);
      toast.success(msg);
      await onReauthenticated?.();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card variant={summary.reauthenticated ? "default" : "sunken"} className="p-4 text-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium text-[var(--hp-text-primary)]">敏感操作安全验证</div>
        <Badge variant={summary.reauthenticated ? "success" : "neutral"}>
          {summary.reauthenticated ? "身份验证有效中" : "变更前需先确认身份"}
        </Badge>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {!summary.reauthenticated ? (
        <div className="space-y-2.5">
          <p className="text-[var(--hp-text-secondary)]">{promptText}</p>
          <div className="flex flex-wrap items-center gap-2">
            {summary.hasPassword ? (
              <form onSubmit={handleReauth} className="flex min-w-[240px] flex-1 items-center gap-2">
                <PasswordInput
                  size="sm"
                  required
                  placeholder="输入当前登录密码"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="flex-1"
                />
                <Button type="submit" size="sm" loading={busy}>
                  确认密码
                </Button>
              </form>
            ) : null}

            {summary.github?.connected ? (
              <a
                href="/api/v1/auth/github/start?intent=reauth"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <GitHubBrandIcon size={14} />
                <span>GitHub 验证</span>
              </a>
            ) : null}

            {summary.google?.connected ? (
              <a
                href="/api/v1/auth/google/start?intent=reauth"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <GoogleBrandIcon size={14} />
                <span>Google 验证</span>
              </a>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="text-[var(--hp-text-muted)]">
          您近期已完成身份验证，可直接进行本页内的安全设置或变更操作。
        </p>
      )}
    </Card>
  );
}
