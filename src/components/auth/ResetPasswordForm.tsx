"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Alert, Button, FormField, Input } from "@/components/ui";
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
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {notice ? (
        <Alert variant="success" className="text-xs">
          {notice}
        </Alert>
      ) : null}

      {isConfirmMode ? (
        <form onSubmit={handleConfirm} className="space-y-4">
          <FormField label={zhCN.auth.newPasswordLabel} htmlFor="reset-new-password" required>
            <Input
              id="reset-new-password"
              name="newPassword"
              type="password"
              size="lg"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder="至少 8 位字符"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </FormField>

          <FormField label="确认新密码" htmlFor="reset-confirm-password" required>
            <Input
              id="reset-confirm-password"
              name="confirmPassword"
              type="password"
              size="lg"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder="请再次输入新密码"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </FormField>

          <Button type="submit" size="lg" loading={submitting} className="w-full">
            {submitting ? "提交中..." : zhCN.auth.submitResetConfirm}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleRequest} className="space-y-4">
          <FormField label={zhCN.auth.emailLabel} htmlFor="reset-email" required>
            <Input
              id="reset-email"
              name="email"
              type="email"
              size="lg"
              required
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>

          <Button type="submit" size="lg" loading={submitting} className="w-full">
            {submitting ? "发送中..." : zhCN.auth.submitResetRequest}
          </Button>
        </form>
      )}

      <div className="flex items-center justify-between pt-1 text-xs text-[var(--hp-text-muted)]">
        <Link href="/login" className="text-[var(--hp-accent)] hover:underline">
          返回登录
        </Link>
        <Link href="/register" className="hover:text-[var(--hp-text-primary)] hover:underline">
          注册新账号
        </Link>
      </div>
    </div>
  );
}
