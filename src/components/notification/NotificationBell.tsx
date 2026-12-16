"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { buttonVariants } from "@/components/ui";
import { cn } from "@/design-system";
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
      className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "shrink-0 whitespace-nowrap px-2 lg:px-2.5")}
    >
      <Bell className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="hidden lg:inline">通知</span>
      {unreadCount > 0 ? (
        <span className="rounded-full bg-[var(--hp-error-fg)] px-1 py-0.5 text-[10px] leading-none font-semibold text-white tabular-nums">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
