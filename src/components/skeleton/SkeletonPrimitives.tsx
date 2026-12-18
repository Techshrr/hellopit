import { Skeleton } from "@/components/ui";
import { cn } from "@/design-system";

export function SkeletonLine({
  className,
}: {
  className?: string;
}) {
  return <Skeleton className={cn("h-4 w-full", className)} />;
}

/**
 * 与 TopicItem 保持等高结构的帖子列表行骨架。
 */
export function SkeletonTopicCard({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5",
        className
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Skeleton className="mt-0.5 h-8 w-8 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <Skeleton className="h-4 w-12 rounded-full" />
            <Skeleton className="h-5 w-3/4 max-w-md" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3.5 w-14" />
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-1">
        <Skeleton className="h-5 w-10 rounded-full" />
      </div>
    </div>
  );
}

export function SkeletonTopicList({
  count = 6,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "divide-y divide-[var(--hp-divider)] rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]",
        className
      )}
    >
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonTopicCard key={index} />
      ))}
    </div>
  );
}

/**
 * 回复楼层骨架行：
 * 遵守 ADR-0005，仅占视觉空间，严禁渲染伪造的真实楼层号（如 #1 / #2）。
 */
export function SkeletonReplyRow({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-3 px-5 py-4", className)}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-7 w-7 rounded-full" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-12 rounded-full" />
        </div>
        <Skeleton className="h-3.5 w-16" />
      </div>
      <div className="space-y-2 pl-9">
        <SkeletonLine className="w-11/12" />
        <SkeletonLine className="w-3/4" />
      </div>
    </div>
  );
}

export function SkeletonTableRow({
  columns = 5,
  className,
}: {
  columns?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid items-center gap-3 px-4 py-3",
        className
      )}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: columns }).map((_, index) => (
        <Skeleton
          key={index}
          className={cn(
            "h-4",
            index === 0 ? "w-3/4" : index === columns - 1 ? "ml-auto w-16" : "w-2/3"
          )}
        />
      ))}
    </div>
  );
}
