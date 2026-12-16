"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, EmptyState, List, ListItem } from "@/components/ui";
import type { TopicListItem } from "@/modules/discussion";

export interface SettingsPreferencesPanelProps {
  initialBookmarks: TopicListItem[];
  initialIgnores: TopicListItem[];
}

export function SettingsPreferencesPanel({
  initialBookmarks,
  initialIgnores,
}: SettingsPreferencesPanelProps) {
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  const [ignores, setIgnores] = useState(initialIgnores);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function removeBookmark(topicPublicId: string) {
    if (busyId) return;
    setBusyId(`b:${topicPublicId}`);
    try {
      const res = await fetch("/api/v1/engagement/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicPublicId }),
      });
      if (res.ok) {
        setBookmarks((prev) => prev.filter((item) => item.publicId !== topicPublicId));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function removeIgnore(topicPublicId: string) {
    if (busyId) return;
    setBusyId(`i:${topicPublicId}`);
    try {
      const res = await fetch("/api/v1/engagement/ignores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicPublicId }),
      });
      if (res.ok) {
        setIgnores((prev) => prev.filter((item) => item.publicId !== topicPublicId));
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card id="topic-preferences" className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-[var(--hp-text-primary)] tabular-nums">
          {`我的收藏夹（${bookmarks.length}）`}
        </h2>
        {bookmarks.length === 0 ? (
          <EmptyState compact title="暂无收藏" description="暂未收藏任何主题。" />
        ) : (
          <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
            {bookmarks.map((item) => (
              <ListItem key={item.publicId} className="flex items-center justify-between gap-2 py-2 text-xs">
                <Link
                  href={`/t/${encodeURIComponent(item.publicId)}`}
                  className="truncate text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] hover:underline"
                >
                  {item.title}
                </Link>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={busyId === `b:${item.publicId}`}
                  onClick={() => void removeBookmark(item.publicId)}
                  className="shrink-0"
                >
                  取消收藏
                </Button>
              </ListItem>
            ))}
          </List>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-[var(--hp-text-primary)] tabular-nums">
          {`已忽略的主题（${ignores.length}）`}
        </h2>
        {ignores.length === 0 ? (
          <EmptyState compact title="暂无忽略项" description="暂无被个人忽略的主题。" />
        ) : (
          <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
            {ignores.map((item) => (
              <ListItem key={item.publicId} className="flex items-center justify-between gap-2 py-2 text-xs">
                <Link
                  href={`/t/${encodeURIComponent(item.publicId)}`}
                  className="truncate text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] hover:underline"
                >
                  {item.title}
                </Link>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={busyId === `i:${item.publicId}`}
                  onClick={() => void removeIgnore(item.publicId)}
                  className="shrink-0"
                >
                  取消忽略
                </Button>
              </ListItem>
            ))}
          </List>
        )}
      </div>
    </Card>
  );
}
