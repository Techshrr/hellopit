"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { CheckCheck } from "lucide-react";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import { Badge, Button, EmptyState, List, ListItem, toast } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicNotificationItem } from "@/modules/notification";
import { formatDateTimeCn } from "@/shared/copy/labels";

const TYPE_LABELS: Record<string, string> = {
  reply: "帖子回复",
  mention: "@提及",
  watch_reply: "关注动态",
  upvote_aggregate: "点赞聚合",
  system: "系统通知",
};

export interface NotificationCenterClientProps {
  initialItems: PublicNotificationItem[];
  initialUnreadCount: number;
}

const NOTIFICATION_EVENT_KINDS = ["notification"] as const;

export function NotificationCenterClient({
  initialItems,
  initialUnreadCount,
}: NotificationCenterClientProps) {
  const [items, setItems] = useState(initialItems);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [filterUnreadOnly, setFilterUnreadOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  const syncNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/notifications?limit=50", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        items?: PublicNotificationItem[];
        unreadCount?: number;
      };
      if (Array.isArray(json.items)) setItems(json.items);
      if (typeof json.unreadCount === "number") setUnreadCount(json.unreadCount);
    } catch {
      // ignore
    }
  }, []);

  const handleRealtimeNotification = useCallback(
    (evt: IncomingStreamEvent) => {
      if (evt.kind !== "notification") return;
      void syncNotifications();
    },
    [syncNotifications]
  );

  useRealtimeStream({
    url: "/api/v1/notifications/stream",
    eventKinds: NOTIFICATION_EVENT_KINDS,
    onEvent: handleRealtimeNotification,
    onFallbackPoll: syncNotifications,
  });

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
        toast.success("全部通知已标为已读");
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hp-divider)] pb-3">
        <div className="flex items-center gap-1.5 text-xs">
          <Button
            type="button"
            variant={!filterUnreadOnly ? "primary" : "ghost"}
            size="sm"
            onClick={() => setFilterUnreadOnly(false)}
          >
            {`全部通知（${items.length}）`}
          </Button>
          <Button
            type="button"
            variant={filterUnreadOnly ? "primary" : "ghost"}
            size="sm"
            onClick={() => setFilterUnreadOnly(true)}
          >
            {`仅看未读（${unreadCount}）`}
          </Button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void markAllRead()}
          loading={busy}
          disabled={unreadCount === 0}
        >
          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>全部标为已读</span>
        </Button>
      </div>

      {displayed.length === 0 ? (
        <EmptyState
          compact
          title="暂无站内通知"
          description={filterUnreadOnly ? "当前没有未读通知。" : "暂无匹配的站内通知记录。"}
        />
      ) : (
        <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
          {displayed.map((item) => {
            const targetHref = item.topicPublicId
              ? item.floor
                ? `/t/${encodeURIComponent(item.topicPublicId)}?floor=${item.floor}#reply-${item.floor}`
                : `/t/${encodeURIComponent(item.topicPublicId)}`
              : "/";

            return (
              <ListItem
                key={item.publicId}
                className={cn("flex items-start justify-between gap-3 text-xs", item.readAt && "opacity-75")}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--hp-text-muted)]">
                    {!item.readAt ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--hp-error-fg)]" aria-hidden="true" />
                    ) : null}
                    <Badge variant="neutral">{TYPE_LABELS[item.type] ?? item.type}</Badge>
                    <span className="font-medium text-[var(--hp-text-secondary)]">
                      {item.actorDisplayName}
                    </span>
                    {item.aggregateCount > 1 ? (
                      <Badge variant="success">{`聚合 ×${item.aggregateCount}`}</Badge>
                    ) : null}
                    <time dateTime={item.updatedAt} className="tabular-nums">
                      {formatDateTimeCn(item.updatedAt)}
                    </time>
                  </div>

                  <Link
                    href={targetHref}
                    className="block text-sm font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
                  >
                    {item.title}
                  </Link>
                  {item.excerpt ? (
                    <p className="text-xs text-[var(--hp-text-secondary)]">{item.excerpt}</p>
                  ) : null}
                </div>

                {!item.readAt ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => void markSingleRead(item.publicId)}
                    className="shrink-0"
                  >
                    标为已读
                  </Button>
                ) : null}
              </ListItem>
            );
          })}
        </List>
      )}
    </div>
  );
}
