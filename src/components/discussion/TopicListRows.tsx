import Link from "next/link";
import { TopicItem } from "@/components/business";
import { EmptyState, List } from "@/components/ui";
import { cn } from "@/design-system";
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
            aria-current={isSelected ? "page" : undefined}
            className={cn(
              "rounded-[var(--hp-radius-md)] px-2.5 py-1 text-xs font-medium no-underline transition-colors",
              isSelected
                ? "bg-[var(--hp-primary)] text-[var(--hp-primary-fg)]"
                : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
            )}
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
      <div data-topic-row tabIndex={-1} className="p-4 outline-none">
        <EmptyState
          compact
          title="当前频道暂无讨论主题"
          description="欢迎选择对应节点发表第一篇讨论或交易信息。"
        />
      </div>
    );
  }

  return (
    <List className="divide-y divide-[var(--hp-divider)]">
      {items.map((item) => (
        <li key={item.publicId}>
          <TopicItem item={item} showNodeBadge={showNodeBadge} />
        </li>
      ))}
    </List>
  );
}
