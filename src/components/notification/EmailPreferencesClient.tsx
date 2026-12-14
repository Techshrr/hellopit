"use client";

import { useState } from "react";
import type { EmailPreferencesView } from "@/modules/notification";

interface EmailPreferencesClientProps {
  initial: EmailPreferencesView;
}

export function EmailPreferencesClient({ initial }: EmailPreferencesClientProps) {
  const [prefs, setPrefs] = useState<EmailPreferencesView>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(payload: {
    communityActivityEnabled?: boolean;
    tradeUpdatesEnabled?: boolean;
    productUpdatesEnabled?: boolean;
    disableAllOptional?: boolean;
  }) {
    const snapshot = prefs;
    setPrefs((prev) =>
      payload.disableAllOptional
        ? {
            ...prev,
            communityActivityEnabled: false,
            tradeUpdatesEnabled: false,
            productUpdatesEnabled: false,
          }
        : {
            ...prev,
            ...(payload.communityActivityEnabled !== undefined
              ? { communityActivityEnabled: payload.communityActivityEnabled }
              : {}),
            ...(payload.tradeUpdatesEnabled !== undefined
              ? { tradeUpdatesEnabled: payload.tradeUpdatesEnabled }
              : {}),
            ...(payload.productUpdatesEnabled !== undefined
              ? { productUpdatesEnabled: payload.productUpdatesEnabled }
              : {}),
          }
    );
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/notifications/email/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        preferences?: EmailPreferencesView;
        error?: { message?: string };
      };
      if (!res.ok || !json.preferences) {
        setPrefs(snapshot);
        setError(json.error?.message ?? "保存失败，请重试");
        return;
      }
      setPrefs(json.preferences);
      setMessage("邮件通知偏好已保存，退订操作仅影响邮件投递，不影响站内通知。");
    } catch {
      setPrefs(snapshot);
      setError("网络请求异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800">
        <label className="flex items-start justify-between gap-4 text-sm">
          <div>
            <div className="font-medium text-neutral-900 dark:text-neutral-100">
              社区互动邮件通知（Community Activity）
            </div>
            <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              包含讨论中 @提及、主题收到新回复、关注（Watch）动态与赞同聚合提醒。
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.communityActivityEnabled}
            disabled={busy}
            onChange={(e) => {
              const checked = e.target.checked;
              void save({ communityActivityEnabled: checked });
            }}
            className="mt-1 h-4 w-4"
          />
        </label>

        <label className="flex items-start justify-between gap-4 border-t border-neutral-100 pt-3 text-sm dark:border-neutral-800">
          <div>
            <div className="font-medium text-neutral-900 dark:text-neutral-100">
              非关键交易进度与评价邮件（Trade Updates）
            </div>
            <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              包含交易进度记录提醒、评价邀请与公开评价/回复通知。关键交易状态变更、取消与风险警示不受此开关影响。
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.tradeUpdatesEnabled}
            disabled={busy}
            onChange={(e) => {
              const checked = e.target.checked;
              void save({ tradeUpdatesEnabled: checked });
            }}
            className="mt-1 h-4 w-4"
          />
        </label>

        <label className="flex items-start justify-between gap-4 border-t border-neutral-100 pt-3 text-sm dark:border-neutral-800">
          <div>
            <div className="font-medium text-neutral-900 dark:text-neutral-100">
              产品更新动态（Product Updates，默认关闭）
            </div>
            <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              独立可选，绝不与注册、商家认证或法律条款绑定。
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.productUpdatesEnabled}
            disabled={busy}
            onChange={(e) => {
              const checked = e.target.checked;
              void save({ productUpdatesEnabled: checked });
            }}
            className="mt-1 h-4 w-4"
          />
        </label>
      </div>

      <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        <strong>必要账户安全与服务通知不可关闭：</strong>
        注册验证、密码重置、换绑告警、OAuth 凭据变动、商家主体状态、关键交易确认/取消/风险警示、重大政策更新与隐私请求通知将始终保障投递。
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save({ disableAllOptional: true })}
          className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          一键关闭全部可选通知邮件
        </button>
      </div>

      {message ? (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">{message}</p>
      ) : null}
      {error ? (
        <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : null}
    </div>
  );
}
