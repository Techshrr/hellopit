"use client";

import Link from "next/link";
import { useState } from "react";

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
        setStatusText(`签到成功 +${data.creditAwarded} Credit`);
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
        <button
          type="button"
          onClick={() => void handleCheckin()}
          disabled={loading || checkedIn}
          className="rounded border border-neutral-300 bg-neutral-50 px-2.5 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
        >
          {loading ? "签到中…" : checkedIn ? "今日已签到" : "每日签到"}
        </button>
        <Link
          href="/settings#credit-ledger"
          className="text-[11px] text-neutral-500 underline hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
        >
          积分流水
        </Link>
      </div>
      {statusText ? (
        <p className="text-[11px] text-emerald-700 dark:text-emerald-400">{statusText}</p>
      ) : null}
      {error ? (
        <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>
      ) : null}
    </div>
  );
}
