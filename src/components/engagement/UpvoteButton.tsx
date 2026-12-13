"use client";

import { useState } from "react";

export interface UpvoteButtonProps {
  targetType: "topic" | "reply";
  targetPublicId: string;
  initialCount: number;
  initialUpvoted: boolean;
  canVote: boolean;
  isOwnContent?: boolean;
}

interface UpvoteResponse {
  upvoted?: boolean;
  upvoteCount?: number;
  error?: { message?: string };
}

export function UpvoteButton({
  targetType,
  targetPublicId,
  initialCount,
  initialUpvoted,
  canVote,
  isOwnContent = false,
}: UpvoteButtonProps) {
  const [count, setCount] = useState(initialCount);
  const [upvoted, setUpvoted] = useState(initialUpvoted);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleToggle() {
    if (!canVote || isOwnContent || pending) return;
    setPending(true);
    setError(null);

    try {
      const res = await fetch("/api/v1/engagement/upvotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType, targetPublicId }),
      });
      const data = (await res.json()) as UpvoteResponse;
      if (!res.ok) {
        setError(data.error?.message ?? "操作失败");
        return;
      }
      if (typeof data.upvoted === "boolean") {
        setUpvoted(data.upvoted);
      }
      if (typeof data.upvoteCount === "number") {
        setCount(data.upvoteCount);
      }
    } catch {
      setError("网络错误");
    } finally {
      setPending(false);
    }
  }

  const title = !canVote
    ? "登录后可赞同"
    : isOwnContent
      ? "不能给自己的内容点赞"
      : upvoted
        ? "取消赞同"
        : "赞同";

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => void handleToggle()}
        disabled={!canVote || isOwnContent || pending}
        aria-pressed={upvoted}
        title={title}
        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
          upvoted
            ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
        } disabled:cursor-not-allowed disabled:opacity-60`}
      >
        <span aria-hidden="true">▲</span>
        <span>{`赞同 ${count}`}</span>
      </button>
      {error ? (
        <span className="text-[11px] text-red-600 dark:text-red-400">{error}</span>
      ) : null}
    </span>
  );
}
