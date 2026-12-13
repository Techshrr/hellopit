"use client";

import Link from "next/link";
import { useState } from "react";
import type { PublicNotificationItem } from "@/modules/notification";

const TYPE_LABELS: Record<string, string> = {
  reply: "主题回复",
  mention: "@提及",
  watch_reply: "关注动态",
  upvote_aggregate: "赞同聚合",
  system: "系统通知",
};

export interface NotificationCenterClientProps {
  initialItems: PublicNotificationItem[];
  initialUnreadCount: number;
}

export function NotificationCenterClient({
  initialItems,
  initialUnreadCount,
}: NotificationCenterClientProps) {
  const [items, setItems] = useState(initialItems);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [filterUnreadOnly, setFilterUnreadOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  async function markAllRead() {
    if (busy || unreadCount === 0) return;
    setBusy(true);
    try {
      const res = await fetch("/api/v1/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (res.ok) {
        const nowIso = new Date().toISOString();
        setItems((prev) =>
          prev.map((item) => (item.readAt ? item : { ...item, readAt: nowIso }))
        );
        setUnreadCount(0);
      }
    } finally {
      setBusy(false);
    }
  }

  async function markSingleRead(publicId: string) {
    const res = await fetch("/api/v1/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ publicIds: [publicId] }),
    });
    if (res.ok) {
      const json = (await res.json()) as { unreadCount?: number };
      const nowIso = new Date().toISOString();
      setItems((prev) =>
        prev.map((item) =>
          item.publicId === publicId ? { ...item, readAt: nowIso } : item
        )
      );
      if (typeof json.unreadCount === "number") {
        setUnreadCount(json.unreadCount);
      }
    }
  }

  const displayed = filterUnreadOnly ? items.filter((item) => !item.readAt) : items;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setFilterUnreadOnly(false)}
            className={`rounded px-2.5 py-1 font-medium ${
              !filterUnreadOnly
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            }`}
          >
            {`全部通知（${items.length}）`}
          </button>
          <button
            type="button"
            onClick={() => setFilterUnreadOnly(true)}
            className={`rounded px-2.5 py-1 font-medium ${
              filterUnreadOnly
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            }`}
          >
            {`仅看未读（${unreadCount}）`}
          </button>
        </div>

        <button
          type="button"
          onClick={() => void markAllRead()}
          disabled={busy || unreadCount === 0}
          className="rounded border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          全部标为已读
        </button>
      </div>

      {displayed.length === 0 ? (
        <p className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
          暂无匹配的站内通知。
        </p>
      ) : (
        <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
          {displayed.map((item) => {
            const targetHref = item.topicPublicId
              ? item.floor
                ? `/t/${encodeURIComponent(item.topicPublicId)}?floor=${item.floor}#reply-${item.floor}`
                : `/t/${encodeURIComponent(item.topicPublicId)}`
              : "/";

            return (
              <li
                key={item.publicId}
                className={`flex items-start justify-between gap-3 py-3 text-xs ${
                  item.readAt ? "opacity-75" : ""
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                    {!item.readAt ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
                    ) : null}
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      {TYPE_LABELS[item.type] ?? item.type}
                    </span>
                    <span className="font-medium text-neutral-700 dark:text-neutral-300">
                      {item.actorDisplayName}
                    </span>
                    {item.aggregateCount > 1 ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {`聚合 ×${item.aggregateCount}`}
                      </span>
                    ) : null}
                    <time dateTime={item.updatedAt}>
                      {item.updatedAt.slice(0, 16).replace("T", " ")}
                    </time>
                  </div>

                  <Link
                    href={targetHref}
                    className="block text-sm font-medium text-neutral-900 hover:underline dark:text-neutral-100"
                  >
                    {item.title}
                  </Link>
                  {item.excerpt ? (
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      {item.excerpt}
                    </p>
                  ) : null}
                </div>

                {!item.readAt ? (
                  <button
                    type="button"
                    onClick={() => void markSingleRead(item.publicId)}
                    className="shrink-0 text-[11px] text-neutral-500 underline hover:text-neutral-800 dark:text-neutral-400"
                  >
                    标为已读
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
