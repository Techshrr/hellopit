"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { PublicAppendItem } from "@/modules/discussion";

export function AppendTimeline({ appends }: { appends: PublicAppendItem[] }) {
  if (appends.length === 0) return null;

  return (
    <div className="mt-3 space-y-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
      {appends.map((item) => (
        <div
          key={item.publicId}
          className="rounded border border-neutral-200 bg-neutral-50/70 px-3 py-2 text-xs dark:border-neutral-800 dark:bg-neutral-800/40"
        >
          <div className="mb-1 flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
            <span className="font-medium">{`附言 #${item.seq}`}</span>
            <time dateTime={item.createdAt}>
              {item.createdAt.slice(0, 16).replace("T", " ")}
            </time>
          </div>
          <div
            className="hp-markdown text-neutral-800 dark:text-neutral-200"
            dangerouslySetInnerHTML={{ __html: item.bodyHtml }}
          />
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
        setError(data.error?.message ?? "追加 Append 失败");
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
    <div className="mt-3 border-t border-neutral-100 pt-2.5 text-xs dark:border-neutral-800">
      {error ? (
        <div role="alert" className="mb-2 rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-red-700">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setMode(mode === "edit" ? "idle" : "edit")}
          className="rounded border border-neutral-200 px-2 py-0.5 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
        >
          限时编辑
        </button>
        <button
          type="button"
          onClick={() => setMode(mode === "append" ? "idle" : "append")}
          className="rounded border border-neutral-200 px-2 py-0.5 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
        >
          追加 Append
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleWithdraw()}
          className="rounded border border-red-200 px-2 py-0.5 text-red-700 hover:bg-red-50 dark:border-red-900/50 dark:text-red-300"
        >
          撤回 Topic
        </button>
      </div>

      {mode === "edit" ? (
        <form onSubmit={handleEditSubmit} className="mt-2 space-y-2">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          />
          <textarea
            rows={5}
            required
            value={bodyMarkdown}
            onChange={(e) => setBodyMarkdown(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white p-2 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-800"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 text-white dark:bg-neutral-100 dark:text-neutral-900"
          >
            保存修改
          </button>
        </form>
      ) : null}

      {mode === "append" ? (
        <form onSubmit={handleAppendSubmit} className="mt-2 space-y-2">
          <textarea
            rows={3}
            required
            maxLength={2000}
            placeholder="追加不可变补充说明（最多 2,000 字符，不触发顶帖）"
            value={appendMarkdown}
            onChange={(e) => setAppendMarkdown(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white p-2 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-800"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 text-white dark:bg-neutral-100 dark:text-neutral-900"
          >
            提交 Append
          </button>
        </form>
      ) : null}
    </div>
  );
}
