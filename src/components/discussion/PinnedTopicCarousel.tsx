"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, ListFilter, Pause, Pin, Play } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { TopicListItem } from "@/modules/discussion";
import { formatDateTimeCn, formatTradeKind } from "@/shared/copy/labels";

export interface PinnedTopicCarouselProps {
  items: TopicListItem[];
  intervalMs?: number;
  className?: string;
}

/**
 * 多置顶帖聚合与单行轮播组件（PinnedTopicCarousel）：
 * - 0 条置顶：不渲染，不占位；
 * - 1 条置顶：渲染静态紧凑单行置顶栏（不展示多余轮播控制按钮）；
 * - >1 条置顶：固定单行高度垂直平滑轮播，支持 1/N 指示、上一条/下一条、暂停/继续与展开全部弹窗，
 *   支持悬停/聚焦自动暂停与系统 `prefers-reduced-motion` 无障碍适配，移动端防横向溢出。
 */
export function PinnedTopicCarousel({
  items,
  intervalMs = 5000,
  className,
}: PinnedTopicCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const safeIndex = useMemo(() => {
    if (items.length === 0) return 0;
    return activeIndex % items.length;
  }, [activeIndex, items.length]);

  useEffect(() => {
    if (items.length <= 1 || paused || hovered || focused || reducedMotion || allOpen) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, Math.max(1500, intervalMs));
    return () => window.clearInterval(timer);
  }, [items.length, paused, hovered, focused, reducedMotion, allOpen, intervalMs]);

  if (items.length === 0) {
    return null;
  }

  const current = items[safeIndex] ?? items[0]!;
  const isSingle = items.length === 1;

  function stepPrev() {
    setPaused(true);
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
  }

  function stepNext() {
    setPaused(true);
    setActiveIndex((prev) => (prev + 1) % items.length);
  }

  return (
    <>
      <div
        data-testid="pinned-carousel"
        data-pinned-mode={isSingle ? "static" : "carousel"}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocused(false);
          }
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            touchStartXRef.current = e.touches[0]!.clientX;
          }
        }}
        onTouchEnd={(e) => {
          const startX = touchStartXRef.current;
          touchStartXRef.current = null;
          if (startX === null || isSingle || e.changedTouches.length === 0) return;
          const dx = e.changedTouches[0]!.clientX - startX;
          if (Math.abs(dx) < 36) return;
          if (dx < 0) {
            stepNext();
          } else {
            stepPrev();
          }
        }}
        className={cn(
          "flex flex-col gap-1.5 border-b border-[var(--hp-divider)] bg-[var(--hp-surface-sunken)]/65 px-3 py-2 sm:h-11 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-4 sm:py-0",
          className
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <span className="hidden shrink-0 items-center gap-1 text-[var(--hp-accent)] sm:inline-flex">
            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
          </span>

          <div
            key={current.publicId}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2",
              !isSingle && !reducedMotion && "animate-[hp-fade-slide-in_180ms_var(--hp-ease-out)]"
            )}
          >
            <Badge
              variant={current.pinScope === "global" ? "accent" : "info"}
              className="shrink-0"
            >
              {current.pinScope === "global" ? "全站置顶" : "版块置顶"}
            </Badge>

            {current.trade ? (
              <Badge variant="trade" className="hidden shrink-0 sm:inline-flex">
                {formatTradeKind(current.trade.tradeKind)}
              </Badge>
            ) : null}

            <Link
              href={`/t/${encodeURIComponent(current.publicId)}`}
              data-testid="pinned-carousel-link"
              className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] hover:underline no-underline sm:text-[13px]"
              title={current.title}
            >
              {current.title}
            </Link>

            <Link
              href={`/n/${encodeURIComponent(current.node.slug)}`}
              className="hidden shrink-0 rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2 py-0.5 text-xs text-[var(--hp-text-muted)] hover:text-[var(--hp-text-primary)] no-underline md:inline-flex"
            >
              {current.node.name}
            </Link>

            <span className="hidden shrink-0 text-xs text-[var(--hp-text-muted)] tabular-nums sm:inline">
              {current.replyCount} 回复
            </span>
          </div>
        </div>

        {!isSingle ? (
          <div className="flex shrink-0 items-center justify-end gap-1">
            <span
              data-testid="pinned-carousel-counter"
              className="mr-0.5 rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface)] px-2 py-0.5 text-xs font-medium text-[var(--hp-text-muted)] tabular-nums"
            >
              {`${safeIndex + 1}/${items.length}`}
            </span>

            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="上一条置顶"
              onClick={stepPrev}
              className="hidden h-7 w-7 px-0 sm:inline-flex"
            >
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="下一条置顶"
              onClick={stepNext}
              className="h-8 w-8 px-0 sm:h-7 sm:w-7"
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={paused ? "继续轮播" : "暂停轮播"}
              aria-pressed={paused}
              onClick={() => setPaused((p) => !p)}
              className="inline-flex h-8 w-8 px-0 sm:h-7 sm:w-7"
            >
              {paused ? (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setAllOpen(true)}
              className="h-8 gap-1 px-2.5 text-xs sm:h-7 sm:px-2"
            >
              <ListFilter className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">查看全部</span>
              <span className="sm:hidden">全部</span>
            </Button>
          </div>
        ) : null}
      </div>

      {!isSingle ? (
        <Dialog open={allOpen} onOpenChange={setAllOpen}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>当前置顶帖子（共 {items.length} 条）</DialogTitle>
              <DialogDescription>
                按置顶范围（全站优先于版块）与置顶权重排序；点击任意标题即可直达详情页。
              </DialogDescription>
            </DialogHeader>
            <ul className="max-h-[60vh] divide-y divide-[var(--hp-divider)] overflow-y-auto rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
              {items.map((item, idx) => (
                <li
                  key={item.publicId}
                  className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[var(--hp-surface-hover)]/50"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] text-[var(--hp-text-muted)]">
                        #{idx + 1}
                      </span>
                      <Badge variant={item.pinScope === "global" ? "accent" : "info"}>
                        {item.pinScope === "global" ? "全站置顶" : "版块置顶"}
                      </Badge>
                      <span className="rounded bg-[var(--hp-surface-sunken)] px-1.5 py-0.5 text-[11px] text-[var(--hp-text-secondary)]">
                        {item.node.name}
                      </span>
                    </div>
                    <Link
                      href={`/t/${encodeURIComponent(item.publicId)}`}
                      onClick={() => setAllOpen(false)}
                      className="block font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] hover:underline no-underline"
                    >
                      {item.title}
                    </Link>
                    <div className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
                      作者：{item.author.displayName} · 回复 {item.replyCount}
                      {item.pinExpiresAt ? ` · 有效期至 ${formatDateTimeCn(item.pinExpiresAt)}` : ""}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
