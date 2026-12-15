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
      aria-label={unreadCount > 0 ? `通知（${unreadCount} 条未读）` : "通知"}
      className="hp-btn hp-btn-secondary hp-btn-sm shrink-0 whitespace-nowrap"
    >
      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      <span className="hidden sm:inline">通知</span>
      {unreadCount > 0 ? (
        <span className="hp-tabular rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
