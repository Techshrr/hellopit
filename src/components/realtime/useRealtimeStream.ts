"use client";

import { useEffect, useRef } from "react";
import type { NotificationStreamSignal } from "@/modules/notification";
import type { RealtimeEvent } from "@/shared/realtime";

export type IncomingStreamEvent = RealtimeEvent | NotificationStreamSignal;

export interface UseRealtimeStreamOptions {
  /** 传 null 时不建立连接 */
  url: string | null;
  /** 订阅的事件名列表（如 `topic.created`、`notification` 等） */
  eventKinds: readonly string[];
  onEvent: (event: IncomingStreamEvent) => void;
  onSessionRevoked?: (reason?: string) => void;
  /** 仅在 SSE 断线重连期间低频触发的兜底同步回调 */
  onFallbackPoll?: () => void;
  fallbackIntervalMs?: number;
}

interface SubscriberHandle {
  eventKinds: Set<string>;
  onEvent: (event: IncomingStreamEvent) => void;
  onSessionRevoked?: (reason?: string) => void;
  onFallbackPoll?: () => void;
}

interface SharedStreamEntry {
  baseUrl: string;
  eventSource: EventSource | null;
  subscribers: Set<SubscriberHandle>;
  connected: boolean;
  revoked: boolean;
  retryAttempt: number;
  lastEventId: string | null;
  seenIds: Set<string>;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  fallbackTimer: ReturnType<typeof setInterval> | null;
  registeredKinds: Set<string>;
  listeners: Map<string, EventListener>;
}

const ALL_STREAM_EVENT_KINDS = [
  "connected",
  "session.revoked",
  "notification",
  "topic_reply",
  "topic.created",
  "topic.reply_created",
  "topic.updated",
  "topic.appended",
  "topic.engagement_changed",
  "topic.pin_changed",
  "topic.moderated",
  "engagement.credit_updated",
  "merchant.updated",
  "trade.intent_updated",
  "trade.progress_created",
  "trade.transaction_updated",
  "trade.report_updated",
  "trade.review_updated",
  "admin.queue_updated",
  "admin.update_run_changed",
] as const;

const sharedStreams = new Map<string, SharedStreamEntry>();
const BACKOFF_STEPS_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

function appendLastEventId(baseUrl: string, lastEventId: string | null): string {
  if (!lastEventId) return baseUrl;
  const separator = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${separator}lastEventId=${encodeURIComponent(lastEventId)}`;
}

function detachEventSource(entry: SharedStreamEntry): void {
  if (!entry.eventSource) return;
  for (const [kind, listener] of entry.listeners.entries()) {
    entry.eventSource.removeEventListener(kind, listener);
  }
  entry.listeners.clear();
  entry.eventSource.onopen = null;
  entry.eventSource.onerror = null;
  entry.eventSource.close();
  entry.eventSource = null;
  entry.connected = false;
}

function scheduleReconnect(entry: SharedStreamEntry): void {
  if (entry.revoked || entry.subscribers.size === 0) return;
  if (entry.reconnectTimer) return;
  const delay =
    BACKOFF_STEPS_MS[Math.min(entry.retryAttempt, BACKOFF_STEPS_MS.length - 1)] ?? 15_000;
  entry.retryAttempt += 1;
  entry.reconnectTimer = setTimeout(() => {
    entry.reconnectTimer = null;
    if (entry.subscribers.size > 0 && !entry.revoked) {
      connectSharedEntry(entry);
    }
  }, delay);
}

function recordSeenId(entry: SharedStreamEntry, id: string | undefined): boolean {
  if (!id) return false;
  if (entry.seenIds.has(id)) return true;
  entry.seenIds.add(id);
  if (entry.seenIds.size > 300) {
    const oldest = entry.seenIds.values().next().value;
    if (oldest) entry.seenIds.delete(oldest);
  }
  return false;
}

function attachKindListener(entry: SharedStreamEntry, kind: string): void {
  if (!entry.eventSource || entry.listeners.has(kind)) return;

  const listener: EventListener = (rawEvt) => {
    const msg = rawEvt as MessageEvent;
    if (msg.lastEventId) {
      entry.lastEventId = msg.lastEventId;
    }
    if (kind === "connected") {
      entry.connected = true;
      entry.retryAttempt = 0;
      return;
    }

    let parsed: IncomingStreamEvent;
    try {
      parsed = JSON.parse(String(msg.data)) as IncomingStreamEvent;
    } catch {
      return;
    }

    if ("id" in parsed && typeof parsed.id === "string") {
      entry.lastEventId = parsed.id;
      if (recordSeenId(entry, parsed.id)) {
        return;
      }
    }

    if (kind === "session.revoked" || parsed.kind === "session.revoked") {
      entry.revoked = true;
      if (entry.reconnectTimer) {
        clearTimeout(entry.reconnectTimer);
        entry.reconnectTimer = null;
      }
      detachEventSource(entry);
      const reason =
        "payload" in parsed && parsed.payload && typeof parsed.payload.reason === "string"
          ? parsed.payload.reason
          : undefined;
      for (const sub of Array.from(entry.subscribers)) {
        sub.onSessionRevoked?.(reason);
      }
      return;
    }

    for (const sub of Array.from(entry.subscribers)) {
      if (sub.eventKinds.has(kind) || sub.eventKinds.has(parsed.kind)) {
        sub.onEvent(parsed);
      }
    }
  };

  entry.listeners.set(kind, listener);
  entry.eventSource.addEventListener(kind, listener);
}

function connectSharedEntry(entry: SharedStreamEntry): void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") return;
  if (entry.revoked || entry.subscribers.size === 0) return;

  detachEventSource(entry);

  const targetUrl = appendLastEventId(entry.baseUrl, entry.lastEventId);
  const es = new EventSource(targetUrl);
  entry.eventSource = es;

  es.onopen = () => {
    entry.connected = true;
    entry.retryAttempt = 0;
  };

  es.onerror = () => {
    entry.connected = false;
    detachEventSource(entry);
    scheduleReconnect(entry);
  };

  for (const kind of entry.registeredKinds) {
    attachKindListener(entry, kind);
  }
}

function acquireSharedStream(
  baseUrl: string,
  sub: SubscriberHandle,
  fallbackIntervalMs: number
): () => void {
  let entry = sharedStreams.get(baseUrl);
  if (!entry) {
    entry = {
      baseUrl,
      eventSource: null,
      subscribers: new Set(),
      connected: false,
      revoked: false,
      retryAttempt: 0,
      lastEventId: null,
      seenIds: new Set(),
      reconnectTimer: null,
      fallbackTimer: null,
      registeredKinds: new Set<string>(ALL_STREAM_EVENT_KINDS),
      listeners: new Map(),
    };
    sharedStreams.set(baseUrl, entry);
  }

  for (const k of sub.eventKinds) {
    if (!entry.registeredKinds.has(k)) {
      entry.registeredKinds.add(k);
      attachKindListener(entry, k);
    }
  }

  entry.subscribers.add(sub);

  if (!entry.eventSource && !entry.revoked && !entry.reconnectTimer) {
    connectSharedEntry(entry);
  }

  if (!entry.fallbackTimer) {
    entry.fallbackTimer = setInterval(() => {
      if (!entry || entry.revoked || entry.connected) return;
      for (const s of Array.from(entry.subscribers)) {
        s.onFallbackPoll?.();
      }
    }, Math.max(10_000, fallbackIntervalMs));
  }

  return () => {
    const current = sharedStreams.get(baseUrl);
    if (!current) return;
    current.subscribers.delete(sub);
    if (current.subscribers.size === 0) {
      if (current.reconnectTimer) {
        clearTimeout(current.reconnectTimer);
        current.reconnectTimer = null;
      }
      if (current.fallbackTimer) {
        clearInterval(current.fallbackTimer);
        current.fallbackTimer = null;
      }
      detachEventSource(current);
      sharedStreams.delete(baseUrl);
    }
  };
}

/**
 * 统一 SSE 实时订阅 Hook（带同 URL 多组件多路复用、Last-Event-ID 断线重放去重、指数退避重连及断线低频兜底）。
 */
export function useRealtimeStream({
  url,
  eventKinds,
  onEvent,
  onSessionRevoked,
  onFallbackPoll,
  fallbackIntervalMs = 30_000,
}: UseRealtimeStreamOptions): void {
  const onEventRef = useRef(onEvent);
  const onSessionRevokedRef = useRef(onSessionRevoked);
  const onFallbackPollRef = useRef(onFallbackPoll);

  useEffect(() => {
    onEventRef.current = onEvent;
    onSessionRevokedRef.current = onSessionRevoked;
    onFallbackPollRef.current = onFallbackPoll;
  });

  const kindsKey = eventKinds.join("|");

  useEffect(() => {
    if (!url) return;
    const handle: SubscriberHandle = {
      eventKinds: new Set(kindsKey.split("|").filter(Boolean)),
      onEvent: (evt) => onEventRef.current(evt),
      onSessionRevoked: (reason) => onSessionRevokedRef.current?.(reason),
      onFallbackPoll: () => onFallbackPollRef.current?.(),
    };
    return acquireSharedStream(url, handle, fallbackIntervalMs);
  }, [url, kindsKey, fallbackIntervalMs]);
}
