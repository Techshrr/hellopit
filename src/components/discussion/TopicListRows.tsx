import Link from "next/link";
import type { TopicListItem, TopicSortMode } from "@/modules/discussion";
import {
  formatDateTimeCn,
  formatTradeKind,
  formatTradeTopicStatus,
} from "@/shared/copy/labels";

const SORT_LABELS: Array<{ key: TopicSortMode; label: string }> = [
  { key: "active", label: "最新活跃" },
  { key: "latest", label: "最新发布" },
  { key: "hot", label: "热门" },
];

export function TopicSortBar({
  baseHref,
  activeSort,
}: {
  baseHref: string;
  activeSort: TopicSortMode;
}) {
  const separator = baseHref.includes("?") ? "&" : "?";

  return (
    <div className="flex items-center gap-1">
      {SORT_LABELS.map((item) => {
        const isSelected = item.key === activeSort;
        const href =
          item.key === "active"
            ? baseHref
            : `${baseHref}${separator}sort=${item.key}`;
        return (
          <Link
            key={item.key}
            href={href}
            className={`rounded-md px-2.5 py-1 text-xs font-medium no-underline transition-colors ${
              isSelected
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

export function TopicListRows({
  items,
  showNodeBadge = true,
}: {
  items: TopicListItem[];
  showNodeBadge?: boolean;
}) {
  if (items.length === 0) {
    return (
      <div
        data-topic-row
        tabIndex={-1}
        className="px-4 py-10 text-center text-xs text-[var(--hp-text-muted)] outline-none"
      >
        当前频道暂无讨论主题，欢迎发表第一篇内容。
      </div>
    );
  }

  return (
    <div className="divide-y divide-[var(--hp-border)]">
      {items.map((item) => {
        const authorName =
          item.author.deleted || !item.author.username
            ? item.author.displayName
            : item.author.username;
        const avatarLetter = authorName.slice(0, 1).toUpperCase() || "H";

        return (
          <article
            key={item.publicId}
            data-topic-row
            tabIndex={-1}
            className="flex items-center justify-between gap-3 px-4 py-3 outline-none transition-colors hover:bg-[var(--hp-surface-hover)]/70 focus:bg-[var(--hp-surface-hover)]"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div
                aria-hidden="true"
                className="mt-0.5 hidden h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--hp-surface-subtle)] text-xs font-semibold text-[var(--hp-text-secondary)] ring-1 ring-[var(--hp-border)] sm:flex"
              >
                {avatarLetter}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="flex flex-wrap items-center gap-1.5 text-[14px] leading-snug font-medium text-[var(--hp-text)]">
                  {item.isPinned ? (
                    <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
                      置顶
                    </span>
                  ) : null}
                  {item.trade ? (
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        item.trade.tradeStatus === "Expired" || item.trade.tradeStatus === "Closed"
                          ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          : item.trade.tradeStatus === "Disputed"
                            ? "bg-red-100 text-red-700 dark:bg-red-900/60 dark:text-red-200"
                            : item.trade.tradeStatus === "Completed"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                              : "bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200"
                      }`}
                    >
                      {`${formatTradeKind(item.trade.tradeKind)} · ${formatTradeTopicStatus(
                        item.trade.tradeStatus
                      )}`}
                    </span>
                  ) : null}
                  <Link
                    href={`/t/${encodeURIComponent(item.publicId)}`}
                    className="min-w-0 break-words text-[var(--hp-text)] hover:text-[var(--hp-accent)] hover:underline"
                  >
                    {item.title}
                  </Link>
                </h2>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--hp-text-muted)]">
                  {showNodeBadge ? (
                    <Link
                      href={`/n/${encodeURIComponent(item.node.slug)}`}
                      className="rounded bg-[var(--hp-surface-subtle)] px-1.5 py-0.5 font-medium text-[var(--hp-text-secondary)] ring-1 ring-[var(--hp-border)] hover:text-[var(--hp-text)]"
                    >
                      {item.node.name}
                    </Link>
                  ) : null}
                  {item.author.deleted || !item.author.username ? (
                    <span>{item.author.displayName}</span>
                  ) : (
                    <Link
                      href={`/u/${encodeURIComponent(item.author.username)}`}
                      className="font-medium text-[var(--hp-text-secondary)] hover:underline"
                    >
                      {item.author.username}
                    </Link>
                  )}
                  {item.author.banned ? (
                    <span className="rounded bg-red-100 px-1 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-950/70 dark:text-red-300">
                      已封禁
                    </span>
                  ) : null}
                  <span>·</span>
                  <time dateTime={item.lastActiveAt}>
                    活跃于 {formatDateTimeCn(item.lastActiveAt)}
                  </time>
                </div>
              </div>
            </div>

            <Link
              href={`/t/${encodeURIComponent(item.publicId)}`}
              aria-label={`回复数 ${item.replyCount}`}
              className="hp-tabular shrink-0 rounded-full bg-[var(--hp-surface-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--hp-text-secondary)] ring-1 ring-[var(--hp-border)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              {item.replyCount}
            </Link>
          </article>
        );
      })}
    </div>
  );
}
