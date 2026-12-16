"use client";

import { useState } from "react";
import { Alert, Button, Card, Switch, toast } from "@/components/ui";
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
      const msg = "邮件通知偏好已保存，退订操作仅影响邮件投递，不影响站内通知。";
      setMessage(msg);
      toast.success("邮件偏好已更新");
    } catch {
      setPrefs(snapshot);
      setError("网络请求异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="divide-y divide-[var(--hp-divider)]">
        <div className="flex items-start justify-between gap-4 p-4 text-sm">
          <div>
            <div className="font-medium text-[var(--hp-text-primary)]">
              社区互动邮件通知（Community Activity）
            </div>
            <div className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
              包含讨论中 @提及、主题收到新回复、关注（Watch）动态与赞同聚合提醒。
            </div>
          </div>
          <Switch
            aria-label="社区互动邮件通知"
            checked={prefs.communityActivityEnabled}
            disabled={busy}
            onCheckedChange={(checked) => void save({ communityActivityEnabled: checked })}
          />
        </div>

        <div className="flex items-start justify-between gap-4 p-4 text-sm">
          <div>
            <div className="font-medium text-[var(--hp-text-primary)]">
              非关键交易进度与评价邮件（Trade Updates）
            </div>
            <div className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
              包含交易进度记录提醒、评价邀请与公开评价/回复通知。关键交易状态变更、取消与风险警示不受此开关影响。
            </div>
          </div>
          <Switch
            aria-label="非关键交易进度与评价邮件"
            checked={prefs.tradeUpdatesEnabled}
            disabled={busy}
            onCheckedChange={(checked) => void save({ tradeUpdatesEnabled: checked })}
          />
        </div>

        <div className="flex items-start justify-between gap-4 p-4 text-sm">
          <div>
            <div className="font-medium text-[var(--hp-text-primary)]">
              产品更新动态（Product Updates，默认关闭）
            </div>
            <div className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
              独立可选，绝不与注册、商家认证或法律条款绑定。
            </div>
          </div>
          <Switch
            aria-label="产品更新动态"
            checked={prefs.productUpdatesEnabled}
            disabled={busy}
            onCheckedChange={(checked) => void save({ productUpdatesEnabled: checked })}
          />
        </div>
      </Card>

      <Alert variant="warning" title="必要账户安全与服务通知不可关闭" className="text-xs">
        注册验证、密码重置、换绑告警、OAuth 凭据变动、商家主体状态、关键交易确认/取消/风险警示、重大政策更新与隐私请求通知将始终保障投递。
      </Alert>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void save({ disableAllOptional: true })}
        >
          一键关闭全部可选通知邮件
        </Button>
      </div>

      {message ? (
        <Alert variant="success" className="text-xs">
          {message}
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}
    </div>
  );
}
