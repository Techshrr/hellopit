"use client";

import { useState } from "react";
import type { ViewerTopicPreferences } from "@/modules/engagement";

export interface TopicPreferenceBarProps {
  topicPublicId: string;
  initial: ViewerTopicPreferences;
}

export function TopicPreferenceBar({
  topicPublicId,
  initial,
}: TopicPreferenceBarProps) {
  const [bookmarked, setBookmarked] = useState(initial.bookmarked);
  const [watched, setWatched] = useState(initial.watched);
  const [ignored, setIgnored] = useState(initial.ignored);
  const [pendingKey, setPendingKey] = useState<"bookmark" | "watch" | "ignore" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  async function toggle(kind: "bookmark" | "watch" | "ignore") {
    if (pendingKey) return;
    setPendingKey(kind);
    setError(null);

    const endpoint =
      kind === "bookmark"
        ? "/api/v1/engagement/bookmarks"
        : kind === "watch"
          ? "/api/v1/engagement/watches"
          : "/api/v1/engagement/ignores";

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicPublicId }),
      });
      const json = (await res.json()) as {
        bookmarked?: boolean;
        watched?: boolean;
        ignored?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "操作失败");
        return;
      }
      if (kind === "bookmark" && typeof json.bookmarked === "boolean") {
        setBookmarked(json.bookmarked);
      } else if (kind === "watch" && typeof json.watched === "boolean") {
        setWatched(json.watched);
      } else if (kind === "ignore" && typeof json.ignored === "boolean") {
        setIgnored(json.ignored);
      }
    } catch {
      setError("网络请求失败");
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => void toggle("bookmark")}
        disabled={pendingKey !== null}
        aria-pressed={bookmarked}
        className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
          bookmarked
            ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
            : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
        }`}
      >
        {bookmarked ? "已收藏" : "收藏"}
      </button>

      <button
        type="button"
        onClick={() => void toggle("watch")}
        disabled={pendingKey !== null}
        aria-pressed={watched}
        className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
          watched
            ? "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
            : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
        }`}
      >
        {watched ? "已关注" : "关注"}
      </button>

      <button
        type="button"
        onClick={() => void toggle("ignore")}
        disabled={pendingKey !== null}
        aria-pressed={ignored}
        className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
          ignored
            ? "border-neutral-400 bg-neutral-200 text-neutral-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-100"
            : "border-neutral-200 bg-white text-neutral-500 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800"
        }`}
      >
        {ignored ? "取消忽略" : "忽略此主题"}
      </button>

      {error ? (
        <span className="text-[11px] text-red-600 dark:text-red-400">{error}</span>
      ) : null}
    </div>
  );
}
