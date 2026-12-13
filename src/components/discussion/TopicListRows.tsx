import Link from "next/link";
import type { TopicListItem, TopicSortMode } from "@/modules/discussion";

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
    <div className="flex items-center gap-1.5">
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
            className={`rounded px-2 py-0.5 text-xs font-medium transition ${
              isSelected
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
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
        className="px-3 py-6 text-center text-xs text-neutral-500 outline-none dark:text-neutral-400"
      >
        当前条件下暂无 Topic，欢迎发布第一条讨论。
      </div>
    );
  }

  return (
    <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
      {items.map((item) => (
        <article
          key={item.publicId}
          data-topic-row
          tabIndex={-1}
          className="flex items-center justify-between gap-3 px-3 py-2.5 outline-none transition hover:bg-neutral-50 focus:bg-neutral-50 dark:hover:bg-neutral-800/40 dark:focus:bg-neutral-800/50"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="flex flex-wrap items-center gap-1.5 truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
              {item.isPinned ? (
                <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
                  置顶
                </span>
              ) : null}
              {item.trade ? (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    item.trade.tradeStatus === "Expired"
                      ? "bg-neutral-200 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
                      : item.trade.tradeStatus === "Disputed"
                        ? "bg-red-100 text-red-700 dark:bg-red-900/60 dark:text-red-200"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200"
                  }`}
                >
                  {`${
                    item.trade.tradeKind === "sell"
                      ? "出售"
                      : item.trade.tradeKind === "buy"
                        ? "求购"
                        : item.trade.tradeKind === "service"
                          ? "服务"
                          : "优惠"
                  } · ${item.trade.tradeStatus}`}
                </span>
              ) : null}
              <Link
                href={`/t/${encodeURIComponent(item.publicId)}`}
                className="hover:underline"
              >
                {item.title}
              </Link>
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
              {showNodeBadge ? (
                <Link
                  href={`/n/${encodeURIComponent(item.node.slug)}`}
                  className="rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                >
                  {item.node.name}
                </Link>
              ) : null}
              {item.author.deleted || !item.author.username ? (
                <span>{item.author.displayName}</span>
              ) : (
                <Link
                  href={`/u/${encodeURIComponent(item.author.username)}`}
                  className="font-medium text-neutral-700 hover:underline dark:text-neutral-300"
                >
                  {item.author.username}
                </Link>
              )}
              {item.author.banned ? (
                <span className="rounded bg-red-100 px-1 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                  已封禁
                </span>
              ) : null}
              <span>·</span>
              <time dateTime={item.lastActiveAt}>
                活跃于 {item.lastActiveAt.slice(0, 16).replace("T", " ")}
              </time>
            </div>
          </div>

          <Link
            href={`/t/${encodeURIComponent(item.publicId)}`}
            aria-label={`回复数 ${item.replyCount}`}
            className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
          >
            {item.replyCount}
          </Link>
        </article>
      ))}
    </div>
  );
}
