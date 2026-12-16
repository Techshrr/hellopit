"use client";

import { useState } from "react";
import { Alert, Button, toast } from "@/components/ui";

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
      toast.success(`已确认接受条款版本 ${version}`);
    } catch {
      setError("网络请求异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (accepted) {
    return (
      <Alert variant="success" className="text-xs">
        您已确认接受当前版本（{version}）。
      </Alert>
    );
  }

  return (
    <div className="space-y-2">
      <Button type="button" size="md" loading={busy} onClick={() => void acceptNow()}>
        {busy ? "提交中..." : `我已阅读并确认接受（${version}）`}
      </Button>
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}
    </div>
  );
}
