"use client";

import { useState } from "react";
import { Bookmark, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/design-system";
import type { ViewerTopicPreferences } from "@/modules/engagement";

export interface TopicPreferenceBarProps {
  topicPublicId: string;
  initial: ViewerTopicPreferences;
}

export function TopicPreferenceBar({
  topicPublicId,
  initial,
}: TopicPreferenceBarProps) {
  const [bookmarked, setBookmarked] = useState(initial.bookmarked);
  const [watched, setWatched] = useState(initial.watched);
  const [ignored, setIgnored] = useState(initial.ignored);
  const [pendingKey, setPendingKey] = useState<"bookmark" | "watch" | "ignore" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(kind: "bookmark" | "watch" | "ignore") {
    if (pendingKey) return;
    setPendingKey(kind);
    setError(null);

    const endpoint =
      kind === "bookmark"
        ? "/api/v1/engagement/bookmarks"
        : kind === "watch"
          ? "/api/v1/engagement/watches"
          : "/api/v1/engagement/ignores";

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicPublicId }),
      });
      const json = (await res.json()) as {
        bookmarked?: boolean;
        watched?: boolean;
        ignored?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "操作失败");
        return;
      }
      if (kind === "bookmark" && typeof json.bookmarked === "boolean") {
        setBookmarked(json.bookmarked);
      } else if (kind === "watch" && typeof json.watched === "boolean") {
        setWatched(json.watched);
      } else if (kind === "ignore" && typeof json.ignored === "boolean") {
        setIgnored(json.ignored);
      }
    } catch {
      setError("网络请求失败");
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => void toggle("bookmark")}
        disabled={pendingKey !== null}
        aria-pressed={bookmarked}
        className={cn(
          bookmarked &&
            "border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)] text-[var(--hp-warning-fg)]"
        )}
      >
        <Bookmark className="h-3 w-3" aria-hidden="true" />
        <span>{bookmarked ? "已收藏" : "收藏"}</span>
      </Button>

      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => void toggle("watch")}
        disabled={pendingKey !== null}
        aria-pressed={watched}
        className={cn(
          watched &&
            "border-[var(--hp-info-border)] bg-[var(--hp-info-bg)] text-[var(--hp-info-fg)]"
        )}
      >
        <Eye className="h-3 w-3" aria-hidden="true" />
        <span>{watched ? "已关注" : "关注"}</span>
      </Button>

      <Button
        type="button"
        variant={ignored ? "secondary" : "outline"}
        size="xs"
        onClick={() => void toggle("ignore")}
        disabled={pendingKey !== null}
        aria-pressed={ignored}
      >
        <EyeOff className="h-3 w-3" aria-hidden="true" />
        <span>{ignored ? "取消忽略" : "忽略此主题"}</span>
      </Button>

      {error ? <span className="text-[11px] text-[var(--hp-error-fg)]">{error}</span> : null}
    </div>
  );
}
