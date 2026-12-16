"use client";

import { useCallback, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { PinnedTopicCarousel } from "@/components/discussion/PinnedTopicCarousel";
import { TopicListRows } from "@/components/discussion/TopicListRows";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import { Button } from "@/components/ui";
import type { TopicListItem, TopicSortMode } from "@/modules/discussion";

export interface TopicListLiveClientProps {
  initialPinnedTopics: TopicListItem[];
  initialTopics: TopicListItem[];
  tabSlug?: string;
  nodeSlug?: string;
  sort: TopicSortMode;
  tradeKind?: string;
  tradeStatus?: string;
  showNodeBadge?: boolean;
}

const STREAM_EVENT_KINDS = [
  "topic.created",
  "topic.reply_created",
  "topic.engagement_changed",
  "topic.updated",
  "topic.moderated",
  "topic.pin_changed",
] as const;

export function TopicListLiveClient({
  initialPinnedTopics,
  initialTopics,
  tabSlug,
  nodeSlug,
  sort,
  tradeKind,
  tradeStatus,
  showNodeBadge = true,
}: TopicListLiveClientProps) {
  const [pinnedTopics, setPinnedTopics] = useState<TopicListItem[]>(initialPinnedTopics);
  const [topics, setTopics] = useState<TopicListItem[]>(initialTopics);
  const [pendingNewCount, setPendingNewCount] = useState(0);
  const [loadingNew, setLoadingNew] = useState(false);

  const streamUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (nodeSlug) params.set("node", nodeSlug);
    else if (tabSlug) params.set("tab", tabSlug);
    const qs = params.toString();
    return qs ? `/api/v1/stream/community?${qs}` : "/api/v1/stream/community";
  }, [nodeSlug, tabSlug]);

  const fetchLatestFeed = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("sort", sort);
    params.set("excludePinned", "true");
    if (nodeSlug) params.set("node", nodeSlug);
    else if (tabSlug) params.set("tab", tabSlug);
    if (tradeKind) params.set("tradeKind", tradeKind);
    if (tradeStatus) params.set("tradeStatus", tradeStatus);

    const res = await fetch(`/api/v1/topics?${params.toString()}`, { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as { items?: TopicListItem[] };
    if (Array.isArray(json.items)) {
      const pinnedIds = new Set(pinnedTopics.map((p) => p.publicId));
      setTopics(json.items.filter((item) => !pinnedIds.has(item.publicId)));
    }
  }, [sort, nodeSlug, tabSlug, tradeKind, tradeStatus, pinnedTopics]);

  const refreshPinsAndFeed = useCallback(async () => {
    const pinParams = new URLSearchParams();
    if (nodeSlug) pinParams.set("node", nodeSlug);
    else if (tabSlug) pinParams.set("tab", tabSlug);
    const pinQs = pinParams.toString();

    const feedParams = new URLSearchParams();
    feedParams.set("sort", sort);
    feedParams.set("excludePinned", "true");
    if (nodeSlug) feedParams.set("node", nodeSlug);
    else if (tabSlug) feedParams.set("tab", tabSlug);
    if (tradeKind) feedParams.set("tradeKind", tradeKind);
    if (tradeStatus) feedParams.set("tradeStatus", tradeStatus);

    const [pinRes, feedRes] = await Promise.all([
      fetch(pinQs ? `/api/v1/topics/pinned?${pinQs}` : "/api/v1/topics/pinned", {
        cache: "no-store",
      }),
      fetch(`/api/v1/topics?${feedParams.toString()}`, { cache: "no-store" }),
    ]);

    let latestPinnedIds = new Set(pinnedTopics.map((p) => p.publicId));
    if (pinRes.ok) {
      const pinJson = (await pinRes.json()) as { items?: TopicListItem[] };
      if (Array.isArray(pinJson.items)) {
        setPinnedTopics(pinJson.items);
        latestPinnedIds = new Set(pinJson.items.map((p) => p.publicId));
      }
    }
    if (feedRes.ok) {
      const feedJson = (await feedRes.json()) as { items?: TopicListItem[] };
      if (Array.isArray(feedJson.items)) {
        setTopics(feedJson.items.filter((item) => !latestPinnedIds.has(item.publicId)));
      }
    }
  }, [nodeSlug, tabSlug, sort, tradeKind, tradeStatus, pinnedTopics]);

  const handleLoadNewTopics = useCallback(async () => {
    if (loadingNew) return;
    setLoadingNew(true);
    try {
      await fetchLatestFeed();
      setPendingNewCount(0);
    } finally {
      setLoadingNew(false);
    }
  }, [loadingNew, fetchLatestFeed]);

  const handleRealtimeEvent = useCallback(
    (evt: IncomingStreamEvent) => {
      if (!("payload" in evt)) return;
      const payload = evt.payload as Record<string, unknown>;

      if (evt.kind === "topic.created") {
        const publicId = typeof payload.topicPublicId === "string" ? payload.topicPublicId : "";
        if (!publicId) return;
        if (nodeSlug && payload.nodeSlug !== nodeSlug) return;
        if (!nodeSlug && tabSlug && payload.tabSlug !== tabSlug) return;
        const alreadyVisible =
          topics.some((t) => t.publicId === publicId) ||
          pinnedTopics.some((p) => p.publicId === publicId);
        if (!alreadyVisible) {
          setPendingNewCount((prev) => prev + 1);
        }
        return;
      }

      if (evt.kind === "topic.reply_created") {
        const publicId = typeof payload.topicPublicId === "string" ? payload.topicPublicId : "";
        if (!publicId) return;
        const nextReplyCount =
          typeof payload.replyCount === "number" ? payload.replyCount : undefined;
        const nextActiveAt =
          typeof payload.lastActiveAt === "string" ? payload.lastActiveAt : undefined;
        const updater = (row: TopicListItem): TopicListItem =>
          row.publicId !== publicId
            ? row
            : {
                ...row,
                replyCount: nextReplyCount ?? row.replyCount + 1,
                lastActiveAt: nextActiveAt ?? row.lastActiveAt,
              };
        setPinnedTopics((prev) => prev.map(updater));
        setTopics((prev) => prev.map(updater));
        return;
      }

      if (evt.kind === "topic.engagement_changed") {
        if (payload.targetType !== "topic") return;
        const publicId = typeof payload.topicPublicId === "string" ? payload.topicPublicId : "";
        const upvoteCount =
          typeof payload.upvoteCount === "number" ? payload.upvoteCount : undefined;
        if (!publicId || upvoteCount === undefined) return;
        const updater = (row: TopicListItem): TopicListItem =>
          row.publicId !== publicId ? row : { ...row, upvoteCount };
        setPinnedTopics((prev) => prev.map(updater));
        setTopics((prev) => prev.map(updater));
        return;
      }

      if (evt.kind === "topic.updated") {
        const publicId = typeof payload.topicPublicId === "string" ? payload.topicPublicId : "";
        const action = typeof payload.action === "string" ? payload.action : "";
        if (!publicId) return;
        if (action === "withdrawn") {
          setTopics((prev) => prev.filter((row) => row.publicId !== publicId));
          setPinnedTopics((prev) => prev.filter((row) => row.publicId !== publicId));
          return;
        }
        if (action === "edited" && typeof payload.title === "string") {
          const nextTitle = payload.title;
          const updater = (row: TopicListItem): TopicListItem =>
            row.publicId !== publicId ? row : { ...row, title: nextTitle };
          setPinnedTopics((prev) => prev.map(updater));
          setTopics((prev) => prev.map(updater));
        }
        return;
      }

      if (evt.kind === "topic.moderated") {
        const publicId = typeof payload.topicPublicId === "string" ? payload.topicPublicId : "";
        const action = typeof payload.action === "string" ? payload.action : "";
        if (!publicId) return;
        if (
          action === "hidden" ||
          action === "purged" ||
          (action === "moved" && nodeSlug && payload.targetNodeSlug !== nodeSlug)
        ) {
          setTopics((prev) => prev.filter((row) => row.publicId !== publicId));
          setPinnedTopics((prev) => prev.filter((row) => row.publicId !== publicId));
          return;
        }
        const updater = (row: TopicListItem): TopicListItem => {
          if (row.publicId !== publicId) return row;
          return {
            ...row,
            isLocked:
              typeof payload.isLocked === "boolean" ? payload.isLocked : row.isLocked,
            isSunk: typeof payload.isSunk === "boolean" ? payload.isSunk : row.isSunk,
          };
        };
        setPinnedTopics((prev) => prev.map(updater));
        setTopics((prev) => prev.map(updater));
        return;
      }

      if (evt.kind === "topic.pin_changed") {
        void refreshPinsAndFeed();
      }
    },
    [nodeSlug, tabSlug, topics, pinnedTopics, refreshPinsAndFeed]
  );

  useRealtimeStream({
    url: streamUrl,
    eventKinds: STREAM_EVENT_KINDS,
    onEvent: handleRealtimeEvent,
    onFallbackPoll: () => {
      void refreshPinsAndFeed();
    },
    fallbackIntervalMs: 30_000,
  });

  return (
    <div>
      {pendingNewCount > 0 ? (
        <div
          role="status"
          data-testid="live-new-topics-banner"
          className="flex items-center justify-between gap-2 border-b border-[var(--hp-border)] bg-[var(--hp-accent-soft)] px-4 py-2 text-xs text-[var(--hp-text-primary)]"
        >
          <span>{`有 ${pendingNewCount} 篇新帖子`}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={loadingNew}
            onClick={() => void handleLoadNewTopics()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>点击查看</span>
          </Button>
        </div>
      ) : null}

      <PinnedTopicCarousel items={pinnedTopics} />

      <TopicListRows items={topics} showNodeBadge={showNodeBadge} />
    </div>
  );
}
