"use client";

import * as React from "react";
import { cn } from "@/design-system";
import { formatExactTimeInZoneCn, formatRelativeTimeCn } from "@/shared/copy/time";

const TimeZoneContext = React.createContext<string>("Asia/Shanghai");

/**
 * 为当前布局树提供用户偏好时区上下文（无登录态默认 Asia/Shanghai）。
 */
export function TimeZoneProvider({
  timeZone,
  children,
}: {
  timeZone?: string | null;
  children: React.ReactNode;
}) {
  const safeZone = (timeZone ?? "").trim() || "Asia/Shanghai";
  return (
    <TimeZoneContext.Provider value={safeZone}>
      {children}
    </TimeZoneContext.Provider>
  );
}

// 全站共享单一 30 秒刷新定时器，页面不可见时暂停，避免大量实例创建多个 interval
let sharedNowMs = Date.now();
const subscribers = new Set<() => void>();
let sharedTimer: ReturnType<typeof setInterval> | null = null;
let visibilityBound = false;

function notifySubscribers() {
  sharedNowMs = Date.now();
  for (const listener of subscribers) {
    listener();
  }
}

function startSharedTimerIfNeeded() {
  if (typeof window === "undefined") return;
  if (!visibilityBound) {
    visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (sharedTimer !== null) {
          clearInterval(sharedTimer);
          sharedTimer = null;
        }
      } else if (subscribers.size > 0 && sharedTimer === null) {
        notifySubscribers();
        sharedTimer = setInterval(notifySubscribers, 30_000);
      }
    });
  }
  if (sharedTimer === null && !document.hidden) {
    sharedTimer = setInterval(notifySubscribers, 30_000);
  }
}

function subscribeTick(listener: () => void): () => void {
  subscribers.add(listener);
  startSharedTimerIfNeeded();
  return () => {
    subscribers.delete(listener);
    if (subscribers.size === 0 && sharedTimer !== null) {
      clearInterval(sharedTimer);
      sharedTimer = null;
    }
  };
}

function getClientNowSnapshot(): number {
  return sharedNowMs;
}

function getServerNowSnapshot(): number {
  return Date.now();
}

export interface RelativeTimeProps
  extends Omit<React.HTMLAttributes<HTMLTimeElement>, "children"> {
  value: string | Date;
  prefix?: string;
  timeZone?: string | null;
}

/**
 * 精确到分钟、自动刷新的相对时间组件：
 * - 共享单一 30 秒定时器，无需刷新页面即可随时间推进；
 * - 桌面端悬停 title 查看按用户时区格式化的完整绝对时间；
 * - 移动端轻触可临时切换展示精确绝对时间（5 秒后或再次轻触恢复）。
 */
export function RelativeTime({
  value,
  prefix,
  timeZone,
  className,
  onClick,
  ...props
}: RelativeTimeProps) {
  const ctxZone = React.useContext(TimeZoneContext);
  const resolvedZone = (timeZone ?? "").trim() || ctxZone || "Asia/Shanghai";
  const nowMs = React.useSyncExternalStore(
    subscribeTick,
    getClientNowSnapshot,
    getServerNowSnapshot
  );
  const [showAbsolute, setShowAbsolute] = React.useState(false);

  const iso = React.useMemo(() => {
    const d = typeof value === "string" ? new Date(value) : value;
    return Number.isNaN(d.getTime()) ? "" : d.toISOString();
  }, [value]);

  React.useEffect(() => {
    if (!showAbsolute) return;
    const timer = window.setTimeout(() => setShowAbsolute(false), 5000);
    return () => window.clearTimeout(timer);
  }, [showAbsolute]);

  if (!iso) return null;

  const exactLabel = formatExactTimeInZoneCn(iso, resolvedZone);
  const relativeLabel = formatRelativeTimeCn(iso, new Date(nowMs));
  const display = showAbsolute ? exactLabel : relativeLabel;

  return (
    <time
      dateTime={iso}
      title={exactLabel}
      suppressHydrationWarning
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) {
          event.stopPropagation();
          setShowAbsolute((prev) => !prev);
        }
      }}
      className={cn(
        "tabular-nums cursor-pointer select-none underline-offset-2 hover:underline decoration-dotted",
        className
      )}
      {...props}
    >
      {prefix ? `${prefix}${display}` : display}
    </time>
  );
}
