"use client";

import { useState } from "react";

interface LegalAcceptButtonProps {
  slug: string;
  version: string;
  locale: string;
  initialAccepted: boolean;
}

export function LegalAcceptButton({
  slug,
  version,
  locale,
  initialAccepted,
}: LegalAcceptButtonProps) {
  const [accepted, setAccepted] = useState(initialAccepted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function acceptNow() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/legal/acceptances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionContext: "major_reacceptance",
          items: [{ slug, version, locale }],
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "确认失败，请稍后重试");
        return;
      }
      setAccepted(true);
    } catch {
      setError("网络请求异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (accepted) {
    return (
      <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
        您已确认接受当前版本（{version}）。
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void acceptNow()}
        className="rounded bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
      >
        {busy ? "提交中..." : `我已阅读并确认接受（${version}）`}
      </button>
      {error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
