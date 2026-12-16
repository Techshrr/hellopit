"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, ConfirmDialog, Input, Textarea, toast } from "@/components/ui";
import type { PublicAppendItem } from "@/modules/discussion";
import { formatDateTimeCn } from "@/shared/copy/labels";
import { MarkdownContent } from "./MarkdownContent";

export function AppendTimeline({ appends }: { appends: PublicAppendItem[] }) {
  if (appends.length === 0) return null;

  return (
    <div className="mt-3 space-y-2 border-t border-[var(--hp-divider)] pt-3">
      {appends.map((item) => (
        <div
          key={item.publicId}
          className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-3.5 py-2.5 text-xs"
        >
          <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--hp-text-muted)]">
            <span className="font-semibold text-[var(--hp-text-secondary)]">
              {`补充内容 #${item.seq}`}
            </span>
            <time dateTime={item.createdAt} className="tabular-nums">
              {formatDateTimeCn(item.createdAt)}
            </time>
          </div>
          <MarkdownContent html={item.bodyHtml} className="text-xs" />
        </div>
      ))}
    </div>
  );
}

export function TopicAuthorControls({
  topicPublicId,
  initialTitle,
  initialMarkdown,
  isAuthor,
  isActive,
  isLocked,
}: {
  topicPublicId: string;
  initialTitle: string;
  initialMarkdown: string;
  isAuthor: boolean;
  isActive: boolean;
  isLocked: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "edit" | "append">("idle");
  const [title, setTitle] = useState(initialTitle);
  const [bodyMarkdown, setBodyMarkdown] = useState(initialMarkdown);
  const [appendMarkdown, setAppendMarkdown] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  if (!isAuthor || !isActive || isLocked) {
    return null;
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/topics/${encodeURIComponent(topicPublicId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, bodyMarkdown }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "编辑失败");
        return;
      }
      setMode("idle");
      toast.success("已保存帖子修改");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/topics/${encodeURIComponent(topicPublicId)}/withdraw`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg = data.error?.message ?? "撤回失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      setWithdrawOpen(false);
      toast.success("帖子已撤回并保留历史占位");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleAppendSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/topics/${encodeURIComponent(topicPublicId)}/appends`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: appendMarkdown }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "添加补充说明失败");
        return;
      }
      setAppendMarkdown("");
      setMode("idle");
      toast.success("补充说明已发布");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-[var(--hp-divider)] pt-3 text-xs">
      {error ? (
        <Alert variant="error" className="mb-2.5 text-xs">
          {error}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setMode(mode === "edit" ? "idle" : "edit")}
        >
          限时编辑
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setMode(mode === "append" ? "idle" : "append")}
        >
          补充内容
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={busy}
          onClick={() => setWithdrawOpen(true)}
        >
          撤回帖子
        </Button>
      </div>

      {mode === "edit" ? (
        <form onSubmit={handleEditSubmit} className="mt-3 space-y-2.5">
          <Input
            type="text"
            size="md"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Textarea
            rows={5}
            required
            value={bodyMarkdown}
            onChange={(e) => setBodyMarkdown(e.target.value)}
            className="font-mono text-xs"
          />
          <Button type="submit" size="sm" loading={busy}>
            保存修改
          </Button>
        </form>
      ) : null}

      {mode === "append" ? (
        <form onSubmit={handleAppendSubmit} className="mt-3 space-y-2.5">
          <Textarea
            rows={3}
            required
            maxLength={2000}
            value={appendMarkdown}
            onChange={(e) => setAppendMarkdown(e.target.value)}
            placeholder="发布不可修改的补充内容（最多 2,000 字符，不改变帖子原有排序）"
            className="font-mono text-xs"
          />
          <Button type="submit" size="sm" loading={busy}>
            发布补充内容
          </Button>
        </form>
      ) : null}

      <ConfirmDialog
        open={withdrawOpen}
        onOpenChange={setWithdrawOpen}
        title="确认撤回帖子"
        description="仅在可配置编辑窗口内且尚无回复时允许撤回；撤回后保留必要的历史占位记录且不可恢复。"
        confirmText="确认撤回"
        destructive
        loading={busy}
        onConfirm={handleWithdraw}
      />
    </div>
  );
}
