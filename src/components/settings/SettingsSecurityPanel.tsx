"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button, Card, ConfirmDialog, FormField, Input, PasswordInput, toast } from "@/components/ui";
import type { AccountCredentialsSummary } from "@/modules/identity";
import { SettingsReauthBanner } from "./SettingsReauthBanner";

export interface SettingsSecurityPanelProps {
  initialSummary: AccountCredentialsSummary;
}

/**
 * 「账号与安全」面板：
 * 管理登录密码设置/修改/移除及绑定邮箱换绑申请，并前置身份重验证横幅。
 */
export function SettingsSecurityPanel({ initialSummary }: SettingsSecurityPanelProps) {
  const [summary, setSummary] = useState(initialSummary);
  const [newPassword, setNewPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [confirmRemovePassword, setConfirmRemovePassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshSummary() {
    const res = await fetch("/api/v1/auth/credentials");
    if (res.ok) {
      setSummary((await res.json()) as AccountCredentialsSummary);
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
        setError(data.error?.message ?? "密码保存失败，请确认已完成身份验证");
        return;
      }
      setNewPassword("");
      const msg = summary.hasPassword ? "登录密码已更新" : "登录密码已设置";
      setNotice(msg);
      toast.success(msg);
      await refreshSummary();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemovePassword() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/credentials/password", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg = data.error?.message ?? "移除密码失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      setConfirmRemovePassword(false);
      const msg = "已移除密码登录方式";
      setNotice(msg);
      toast.success(msg);
      await refreshSummary();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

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
        setError(data.error?.message ?? "更换邮箱申请失败，请先验证当前身份");
        return;
      }
      setNewEmail("");
      const msg = data.message ?? "验证邮件已发送至新邮箱，请查收并完成确认";
      setNotice(msg);
      toast.success(msg);
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <SettingsReauthBanner summary={summary} onReauthenticated={refreshSummary} />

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

      <Card className="p-5">
        <form onSubmit={handleSetPassword} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">登录密码</h2>
              <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
                {summary.hasPassword
                  ? "已启用密码登录；建议定期更换为包含字母与数字的强密码。"
                  : "当前尚未设置密码（您可使用第三方账号登录），设置后即可通过邮箱与密码登录。"}
              </p>
            </div>
            <span className="text-xs font-medium text-[var(--hp-text-secondary)]">
              {summary.hasPassword ? "已设置" : "未设置"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PasswordInput
              size="md"
              required
              minLength={8}
              placeholder={
                summary.hasPassword ? "输入新密码（至少 8 位）" : "设置登录密码（至少 8 位）"
              }
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="min-w-[240px] max-w-sm flex-1"
            />
            <Button type="submit" size="md" loading={busy}>
              {summary.hasPassword ? "更新密码" : "设置密码"}
            </Button>
            {summary.hasPassword ? (
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={busy}
                onClick={() => setConfirmRemovePassword(true)}
                className="text-[var(--hp-error-fg)] hover:text-[var(--hp-error-fg)]"
              >
                移除密码
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <form onSubmit={handleEmailChange} className="space-y-4">
          <FormField
            label="更换绑定邮箱"
            htmlFor="settings-new-email"
            description="用于登录验证、密码找回与重要安全提醒；在新邮箱完成确认前，原邮箱仍继续有效。"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="settings-new-email"
                type="email"
                required
                placeholder="输入新的邮箱地址"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="min-w-[240px] max-w-sm flex-1"
              />
              <Button type="submit" variant="secondary" size="md" loading={busy}>
                发送确认邮件
              </Button>
            </div>
          </FormField>
        </form>
      </Card>

      <ConfirmDialog
        open={confirmRemovePassword}
        onOpenChange={setConfirmRemovePassword}
        title="确认移除密码登录"
        description="移除后将无法再使用密码登录。请确保您至少已绑定一个第三方登录账号（GitHub 或 Google）。"
        confirmText="确认移除"
        destructive
        loading={busy}
        onConfirm={handleRemovePassword}
      />
    </div>
  );
}
