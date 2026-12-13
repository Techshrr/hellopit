"use client";

import Link from "next/link";
import { useState } from "react";
import type { TopicListItem } from "@/modules/discussion";

export interface SettingsPreferencesPanelProps {
  initialBookmarks: TopicListItem[];
  initialIgnores: TopicListItem[];
}

export function SettingsPreferencesPanel({
  initialBookmarks,
  initialIgnores,
}: SettingsPreferencesPanelProps) {
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  const [ignores, setIgnores] = useState(initialIgnores);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function removeBookmark(topicPublicId: string) {
    if (busyId) return;
    setBusyId(`b:${topicPublicId}`);
    try {
      const res = await fetch("/api/v1/engagement/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicPublicId }),
      });
      if (res.ok) {
        setBookmarks((prev) => prev.filter((item) => item.publicId !== topicPublicId));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function removeIgnore(topicPublicId: string) {
    if (busyId) return;
    setBusyId(`i:${topicPublicId}`);
    try {
      const res = await fetch("/api/v1/engagement/ignores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicPublicId }),
      });
      if (res.ok) {
        setIgnores((prev) => prev.filter((item) => item.publicId !== topicPublicId));
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      id="topic-preferences"
      className="grid grid-cols-1 gap-4 rounded border border-neutral-200 p-4 md:grid-cols-2 dark:border-neutral-800"
    >
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {`我的收藏夹（${bookmarks.length}）`}
        </h2>
        {bookmarks.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">暂无收藏的主题。</p>
        ) : (
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {bookmarks.map((item) => (
              <li
                key={item.publicId}
                className="flex items-center justify-between gap-2 py-1.5 text-xs"
              >
                <Link
                  href={`/t/${encodeURIComponent(item.publicId)}`}
                  className="truncate text-neutral-800 hover:underline dark:text-neutral-200"
                >
                  {item.title}
                </Link>
                <button
                  type="button"
                  disabled={busyId === `b:${item.publicId}`}
                  onClick={() => void removeBookmark(item.publicId)}
                  className="shrink-0 text-[11px] text-neutral-500 underline hover:text-neutral-800 dark:text-neutral-400"
                >
                  取消收藏
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {`已忽略的主题（${ignores.length}）`}
        </h2>
        {ignores.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            暂无被个人忽略的主题。
          </p>
        ) : (
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {ignores.map((item) => (
              <li
                key={item.publicId}
                className="flex items-center justify-between gap-2 py-1.5 text-xs"
              >
                <Link
                  href={`/t/${encodeURIComponent(item.publicId)}`}
                  className="truncate text-neutral-800 hover:underline dark:text-neutral-200"
                >
                  {item.title}
                </Link>
                <button
                  type="button"
                  disabled={busyId === `i:${item.publicId}`}
                  onClick={() => void removeIgnore(item.publicId)}
                  className="shrink-0 text-[11px] text-neutral-500 underline hover:text-neutral-800 dark:text-neutral-400"
                >
                  取消忽略
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
