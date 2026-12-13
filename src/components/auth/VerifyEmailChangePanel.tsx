"use client";

import Link from "next/link";
import { useState } from "react";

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
        <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      ) : null}

      {newEmail ? (
        <div className="space-y-3 rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <p>绑定邮箱已成功切换为：{newEmail}。</p>
          <Link href="/settings" className="underline">
            返回个人账户中心
          </Link>
        </div>
      ) : token ? (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            请点击下方按钮确认更换绑定邮箱；在此之前，您的原邮箱与既有登录状态均保持有效。
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900"
          >
            {busy ? "确认中..." : "确认更换绑定邮箱"}
          </button>
        </div>
      ) : (
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          缺少有效的邮箱换绑令牌，请在个人账户中心重新发起更换绑定邮箱流程。
        </p>
      )}
    </div>
  );
}
