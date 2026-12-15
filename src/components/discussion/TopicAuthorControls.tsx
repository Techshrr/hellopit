"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { PublicAppendItem } from "@/modules/discussion";
import { formatDateTimeCn } from "@/shared/copy/labels";
import { MarkdownContent } from "./MarkdownContent";

export function AppendTimeline({ appends }: { appends: PublicAppendItem[] }) {
  if (appends.length === 0) return null;

  return (
    <div className="mt-3 space-y-2 border-t border-[var(--hp-border)] pt-3">
      {appends.map((item) => (
        <div
          key={item.publicId}
          className="rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface-subtle)] px-3.5 py-2.5 text-xs"
        >
          <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--hp-text-muted)]">
            <span className="font-semibold text-[var(--hp-text-secondary)]">
              {`附言 #${item.seq}`}
            </span>
            <time dateTime={item.createdAt}>{formatDateTimeCn(item.createdAt)}</time>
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
        setError(data.error?.message ?? "撤回失败");
        return;
      }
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
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-[var(--hp-border)] pt-3 text-xs">
      {error ? (
        <div
          role="alert"
          className="mb-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setMode(mode === "edit" ? "idle" : "edit")}
          className="hp-btn hp-btn-secondary hp-btn-sm"
        >
          限时编辑
        </button>
        <button
          type="button"
          onClick={() => setMode(mode === "append" ? "idle" : "append")}
          className="hp-btn hp-btn-secondary hp-btn-sm"
        >
          补充说明
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleWithdraw()}
          className="hp-btn hp-btn-sm border border-red-300 bg-transparent text-red-700 hover:bg-red-50 dark:border-red-800/70 dark:text-red-300 dark:hover:bg-red-950/40"
        >
          撤回主题
        </button>
      </div>

      {mode === "edit" ? (
        <form onSubmit={handleEditSubmit} className="mt-3 space-y-2.5">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="hp-input h-9 px-3 text-xs"
          />
          <textarea
            rows={5}
            required
            value={bodyMarkdown}
            onChange={(e) => setBodyMarkdown(e.target.value)}
            className="hp-input p-2.5 font-mono text-xs"
          />
          <button type="submit" disabled={busy} className="hp-btn hp-btn-primary hp-btn-sm">
            {busy ? "保存中..." : "保存修改"}
          </button>
        </form>
      ) : null}

      {mode === "append" ? (
        <form onSubmit={handleAppendSubmit} className="mt-3 space-y-2.5">
          <textarea
            rows={3}
            required
            maxLength={2000}
            value={appendMarkdown}
            onChange={(e) => setAppendMarkdown(e.target.value)}
            placeholder="发布不可修改的补充说明（最多 2,000 字符，不改变主题原有排序）"
            className="hp-input p-2.5 font-mono text-xs"
          />
          <button type="submit" disabled={busy} className="hp-btn hp-btn-primary hp-btn-sm">
            {busy ? "提交中..." : "发布补充说明"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
