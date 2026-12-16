"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Button } from "@/components/ui";

export function VerifyEmailChangePanel({ token }: { token?: string }) {
  const [newEmail, setNewEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleConfirm() {
    if (!token) return;
    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/v1/auth/email-change/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        email?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "换绑验证失败，请确认链接是否过期");
        return;
      }
      setNewEmail(data.email ?? "新邮箱");
    } catch {
      setError("网络请求失败，请稍后重试");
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

      {newEmail ? (
        <Alert variant="success" className="text-xs">
          <div className="space-y-2">
            <p>绑定邮箱已成功切换为：{newEmail}。</p>
            <Link href="/settings" className="inline-block font-medium underline">
              返回个人账户中心
            </Link>
          </div>
        </Alert>
      ) : token ? (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-[var(--hp-text-secondary)]">
            请点击下方按钮确认更换绑定邮箱；在此之前，您的原邮箱与既有登录状态均保持有效。
          </p>
          <Button type="button" size="lg" loading={busy} onClick={handleConfirm} className="w-full">
            {busy ? "确认中..." : "确认更换绑定邮箱"}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-[var(--hp-text-muted)]">
          缺少有效的邮箱换绑令牌，请在个人账户中心重新发起更换绑定邮箱流程。
        </p>
      )}
    </div>
  );
}
