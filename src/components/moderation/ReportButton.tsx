"use client";

import { useState } from "react";

export function ReportButton({
  targetType,
  targetPublicId,
}: {
  targetType: "topic" | "reply";
  targetPublicId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleReport() {
    if (busy) return;
    const reason = window.prompt("请输入举报原因（2–500 字符）：");
    if (!reason || reason.trim().length < 2) return;

    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/moderation/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          targetPublicId,
          reason: reason.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setMessage(json.error?.message ?? "提交举报失败");
        return;
      }
      setMessage("已提交举报");
    } catch {
      setMessage("网络错误");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => void handleReport()}
        disabled={busy}
        className="rounded border border-neutral-200 px-2 py-0.5 text-[11px] text-neutral-500 hover:bg-neutral-50 hover:text-neutral-800 dark:border-neutral-700 dark:text-neutral-400 dark:hover:bg-neutral-800"
      >
        {busy ? "举报中…" : "举报"}
      </button>
      {message ? (
        <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
          {message}
        </span>
      ) : null}
    </span>
  );
}
