"use client";

import Link from "next/link";
import { useState } from "react";
import type { UnsubscribeScope } from "@/modules/notification";

interface EmailUnsubscribeClientProps {
  token: string;
  valid: boolean;
  category?: UnsubscribeScope;
  alreadyUnsubscribed?: boolean;
  errorMessage?: string;
}

const CATEGORY_LABELS: Record<UnsubscribeScope, string> = {
  community_activity: "社区互动邮件通知（@提及、回复、关注主题与赞同聚合）",
  trade_updates: "非关键交易进度与评价邮件",
  product_updates: "产品更新动态邮件",
  all_optional: "全部可选通知邮件",
};

export function EmailUnsubscribeClient({
  token,
  valid,
  category,
  alreadyUnsubscribed,
  errorMessage,
}: EmailUnsubscribeClientProps) {
  const [done, setDone] = useState<boolean>(Boolean(alreadyUnsubscribed));
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(errorMessage ?? null);

  async function confirmUnsubscribe() {
    setBusy(true);
    setStatusError(null);
    try {
      const res = await fetch("/api/v1/notifications/email/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, source: "web_confirm" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setStatusError(
          json.error?.message ?? "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置"
        );
        return;
      }
      setDone(true);
    } catch {
      setStatusError("网络请求异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (!valid || !category) {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-red-600 dark:text-red-400">
          {statusError ?? "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置。"}
        </p>
        <div>
          <Link
            href="/settings/notifications/email"
            className="inline-block rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
          >
            前往邮件通知偏好中心
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="rounded border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-800/40 dark:text-neutral-300">
        待退订邮件类别：<strong>{CATEGORY_LABELS[category]}</strong>
      </div>

      {done ? (
        <div className="space-y-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
          <p>已完成退订生效！后续将不再向您发送该类别可选邮件（您的站内通知与重要安全邮件不受影响）。</p>
          <p>
            需要精细调整？可随时登录后前往{" "}
            <Link href="/settings/notifications/email" className="underline">
              邮件通知偏好中心
            </Link>
            。
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            为避免邮件安全扫描器预加载误操作，退订仅在您点击下方确认按钮后正式生效。
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirmUnsubscribe()}
            className="rounded bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {busy ? "正在处理..." : "确认退订此类邮件"}
          </button>
        </div>
      )}

      {statusError ? (
        <p className="text-xs text-red-600 dark:text-red-400">{statusError}</p>
      ) : null}
    </div>
  );
}
