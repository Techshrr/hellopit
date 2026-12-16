"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import { buttonVariants } from "@/components/ui";
import { cn } from "@/design-system";

const BELL_EVENT_KINDS = ["notification"] as const;

export function NotificationBell() {
  const [unreadCount, setUnreadCount] = useState(0);
  const [sessionRevoked, setSessionRevoked] = useState(false);

  const syncUnread = useCallback(() => {
    void fetch("/api/v1/notifications?limit=1", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as { unreadCount?: number };
        if (typeof json.unreadCount === "number") {
          setUnreadCount(json.unreadCount);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/v1/notifications?limit=1", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok || !active) return;
        const json = (await res.json()) as { unreadCount?: number };
        if (typeof json.unreadCount === "number" && active) {
          setUnreadCount(json.unreadCount);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleEvent = useCallback((signal: IncomingStreamEvent) => {
    if (signal.kind !== "notification") return;
    const count = "unreadCount" in signal ? signal.unreadCount : undefined;
    if (typeof count === "number") {
      setUnreadCount(count);
    } else {
      setUnreadCount((prev) => prev + 1);
    }
  }, []);

  useRealtimeStream({
    url: sessionRevoked ? null : "/api/v1/notifications/stream",
    eventKinds: BELL_EVENT_KINDS,
    onEvent: handleEvent,
    onFallbackPoll: syncUnread,
    onSessionRevoked: () => {
      setSessionRevoked(true);
      setUnreadCount(0);
    },
  });

  return (
    <Link
      href="/notifications"
      aria-label={unreadCount > 0 ? `通知（${unreadCount} 条未读）` : "通知"}
      className={cn(
        buttonVariants({ variant: "secondary", size: "sm" }),
        "relative h-10 w-10 shrink-0 whitespace-nowrap px-0 md:h-8 md:w-auto md:px-2.5"
      )}
    >
      <Bell className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
      <span className="hidden lg:inline">通知</span>
      {unreadCount > 0 ? (
        <span className="absolute -top-1 -right-1 rounded-full bg-[var(--hp-badge-danger-bg)] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-[var(--hp-badge-danger-fg)] tabular-nums md:static">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
