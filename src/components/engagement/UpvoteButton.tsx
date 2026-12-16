"use client";

import { useState } from "react";
import { ChevronUp } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/design-system";

export interface UpvoteButtonProps {
  targetType: "topic" | "reply";
  targetPublicId: string;
  initialCount: number;
  initialUpvoted: boolean;
  canVote: boolean;
  isOwnContent?: boolean;
}

interface UpvoteResponse {
  upvoted?: boolean;
  upvoteCount?: number;
  error?: { message?: string };
}

export function UpvoteButton({
  targetType,
  targetPublicId,
  initialCount,
  initialUpvoted,
  canVote,
  isOwnContent = false,
}: UpvoteButtonProps) {
  const [localOverride, setLocalOverride] = useState<{
    baseCount: number;
    count: number;
    upvoted: boolean;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count =
    localOverride && localOverride.baseCount === initialCount
      ? localOverride.count
      : initialCount;
  const upvoted =
    localOverride && localOverride.baseCount === initialCount
      ? localOverride.upvoted
      : initialUpvoted;

  const [hint, setHint] = useState<string | null>(null);

  async function handleToggle() {
    if (pending) return;
    if (!canVote) {
      setHint("登录后即可为喜欢的内容点赞");
      return;
    }
    if (isOwnContent) {
      setHint("不能给自己的内容点赞");
      return;
    }
    setPending(true);
    setError(null);
    setHint(null);

    try {
      const res = await fetch("/api/v1/engagement/upvotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType, targetPublicId }),
      });
      const data = (await res.json()) as UpvoteResponse;
      if (!res.ok) {
        setError(data.error?.message ?? "操作失败");
        return;
      }
      setLocalOverride({
        baseCount: initialCount,
        count: typeof data.upvoteCount === "number" ? data.upvoteCount : count,
        upvoted: typeof data.upvoted === "boolean" ? data.upvoted : upvoted,
      });
    } catch {
      setError("网络错误");
    } finally {
      setPending(false);
    }
  }

  const title = !canVote
    ? "登录后可点赞"
    : isOwnContent
      ? "不能给自己的内容点赞"
      : upvoted
        ? "取消点赞"
        : "点赞";

  return (
    <span className="inline-flex items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => void handleToggle()}
        disabled={pending}
        aria-disabled={!canVote || isOwnContent || pending || undefined}
        aria-pressed={upvoted}
        title={title}
        className={cn(
          "tabular-nums",
          (!canVote || isOwnContent) && "text-[var(--hp-text-secondary)]",
          upvoted &&
            "border-[var(--hp-success-border)] bg-[var(--hp-success-bg)] text-[var(--hp-success-fg)] hover:brightness-95"
        )}
      >
        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{`点赞 ${count}`}</span>
      </Button>
      {error ? <span className="text-xs text-[var(--hp-error-fg)]">{error}</span> : null}
      {!error && hint ? <span className="text-xs text-[var(--hp-text-muted)]">{hint}</span> : null}
    </span>
  );
}
