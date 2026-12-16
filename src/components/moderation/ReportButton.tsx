"use client";

import { useState } from "react";
import { Flag } from "lucide-react";
import { Button, PromptDialog, toast } from "@/components/ui";

export function ReportButton({
  targetType,
  targetPublicId,
}: {
  targetType: "topic" | "reply";
  targetPublicId: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleReportSubmit(reason: string) {
    if (busy) return;
    setBusy(true);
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
        toast.error(json.error?.message ?? "提交举报失败");
        return;
      }
      setOpen(false);
      toast.success("已提交举报，治理团队将尽快核查处理");
    } catch {
      toast.error("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={() => setOpen(true)}
        disabled={busy}
        className="text-[var(--hp-text-muted)] hover:text-[var(--hp-error-fg)]"
      >
        <Flag className="h-3 w-3" aria-hidden="true" />
        <span>举报</span>
      </Button>

      <PromptDialog
        open={open}
        onOpenChange={setOpen}
        title={targetType === "topic" ? "举报主题" : "举报回复"}
        description="请客观说明违规事实或风险情况，治理记录将受到隐私隔离保护。"
        label="举报原因"
        placeholder="请输入举报原因（2–500 字符）"
        minLength={2}
        maxLength={500}
        multiline
        confirmText="提交举报"
        loading={busy}
        onSubmit={handleReportSubmit}
      />
    </>
  );
}
