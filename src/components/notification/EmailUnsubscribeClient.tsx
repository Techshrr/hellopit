"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Button, buttonVariants, Card, toast } from "@/components/ui";
import { cn } from "@/design-system";
import type { UnsubscribeScope } from "@/modules/notification";

interface EmailUnsubscribeClientProps {
  token: string;
  valid: boolean;
  category?: UnsubscribeScope;
  alreadyUnsubscribed?: boolean;
  errorMessage?: string;
}

const CATEGORY_LABELS: Record<UnsubscribeScope, string> = {
  community_activity: "社区互动邮件通知（@提及、回复、关注帖子与点赞聚合）",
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
      toast.success("邮件退订已生效");
    } catch {
      setStatusError("网络请求异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (!valid || !category) {
    return (
      <div className="space-y-3 text-sm">
        <Alert variant="error" className="text-xs">
          {statusError ?? "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置。"}
        </Alert>
        <div>
          <Link
            href="/settings/notifications/email"
            className={cn(buttonVariants({ variant: "primary", size: "sm" }))}
          >
            前往邮件通知偏好中心
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-sm">
      <Card variant="sunken" className="p-3.5 text-xs text-[var(--hp-text-secondary)]">
        待退订邮件类别：<strong className="text-[var(--hp-text-primary)]">{CATEGORY_LABELS[category]}</strong>
      </Card>

      {done ? (
        <Alert variant="success" className="text-xs">
          <div className="space-y-1.5">
            <p>已完成退订生效！后续将不再向您发送该类别可选邮件（您的站内通知与重要安全邮件不受影响）。</p>
            <p>
              需要精细调整？可随时登录后前往{" "}
              <Link href="/settings/notifications/email" className="font-medium underline">
                邮件通知偏好中心
              </Link>
              。
            </p>
          </div>
        </Alert>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-[var(--hp-text-muted)]">
            为避免邮件安全扫描器预加载误操作，退订仅在您点击下方确认按钮后正式生效。
          </p>
          <Button type="button" size="md" loading={busy} onClick={() => void confirmUnsubscribe()}>
            {busy ? "正在处理..." : "确认退订此类邮件"}
          </Button>
        </div>
      )}

      {statusError ? (
        <Alert variant="error" className="text-xs">
          {statusError}
        </Alert>
      ) : null}
    </div>
  );
}
