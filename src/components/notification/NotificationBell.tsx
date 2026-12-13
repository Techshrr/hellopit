"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { NotificationStreamSignal } from "@/modules/notification";

export function NotificationBell() {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let active = true;

    void fetch("/api/v1/notifications?limit=1")
      .then(async (res) => {
        if (!res.ok || !active) return;
        const json = (await res.json()) as { unreadCount?: number };
        if (typeof json.unreadCount === "number" && active) {
          setUnreadCount(json.unreadCount);
        }
      })
      .catch(() => undefined);

    const es = new EventSource("/api/v1/notifications/stream");
    const onNotification = (evt: MessageEvent) => {
      try {
        const signal = JSON.parse(String(evt.data)) as NotificationStreamSignal;
        if (typeof signal.unreadCount === "number") {
          setUnreadCount(signal.unreadCount);
        } else {
          setUnreadCount((prev) => prev + 1);
        }
      } catch {
        // ignore
      }
    };
    es.addEventListener("notification", onNotification as EventListener);

    return () => {
      active = false;
      es.removeEventListener("notification", onNotification as EventListener);
      es.close();
    };
  }, []);

  return (
    <Link
      href="/notifications"
      className="inline-flex items-center gap-1 rounded border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
    >
      <span>通知</span>
      {unreadCount > 0 ? (
        <span className="rounded-full bg-red-600 px-1.5 py-0.2 text-[10px] font-semibold text-white">
          {unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
