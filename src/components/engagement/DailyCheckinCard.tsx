"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarCheck } from "lucide-react";
import { Button, toast } from "@/components/ui";

interface CheckinResponse {
  checkedIn?: boolean;
  alreadyCheckedIn?: boolean;
  creditAwarded?: number;
  error?: { message?: string };
}

export function DailyCheckinCard() {
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [checkedIn, setCheckedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCheckin() {
    if (loading || checkedIn) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/v1/engagement/checkin", {
        method: "POST",
      });
      const data = (await res.json()) as CheckinResponse;
      if (!res.ok) {
        setError(data.error?.message ?? "签到失败，请稍后重试");
        return;
      }

      setCheckedIn(true);
      if (data.alreadyCheckedIn) {
        setStatusText("今日已签到");
      } else if (typeof data.creditAwarded === "number" && data.creditAwarded > 0) {
        const msg = `签到成功，获得 +${data.creditAwarded} 积分`;
        setStatusText(msg);
        toast.success(msg);
      } else {
        setStatusText("今日已签到");
      }
    } catch {
      setError("网络请求失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={loading}
          disabled={checkedIn}
          onClick={() => void handleCheckin()}
        >
          <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{loading ? "签到中…" : checkedIn ? "今日已签到" : "每日签到"}</span>
        </Button>
        <Link
          href="/settings#credit-ledger"
          className="text-[11px] text-[var(--hp-text-muted)] transition-colors hover:text-[var(--hp-accent)]"
        >
          积分流水
        </Link>
      </div>
      {statusText ? (
        <p className="text-[11px] text-[var(--hp-success-fg)]">{statusText}</p>
      ) : null}
      {error ? <p className="text-[11px] text-[var(--hp-error-fg)]">{error}</p> : null}
    </div>
  );
}
