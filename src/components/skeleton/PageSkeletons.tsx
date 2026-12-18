import { Skeleton } from "@/components/ui";
import {
  SkeletonLine,
  SkeletonReplyRow,
  SkeletonTableRow,
  SkeletonTopicList,
} from "./SkeletonPrimitives";

/**
 * 社区首页与版块列表页等尺寸骨架（对齐 CommunityShell max-w-[76rem]）。
 */
export function SkeletonCommunityFeedPage() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="社区列表加载中"
      className="mx-auto w-full max-w-[76rem] px-3 py-5 sm:px-6"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-7 w-40" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-8 w-16 rounded-[var(--hp-radius-md)]" />
              <Skeleton className="h-8 w-16 rounded-[var(--hp-radius-md)]" />
            </div>
          </div>
          <Skeleton className="h-10 w-full rounded-[var(--hp-radius-lg)]" />
          <SkeletonTopicList count={7} />
        </div>

        <aside className="hidden space-y-4 lg:block">
          <div className="space-y-3 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4">
            <Skeleton className="h-4 w-24" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-16 rounded-full" />
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-14 rounded-full" />
              <Skeleton className="h-6 w-18 rounded-full" />
            </div>
          </div>
          <div className="space-y-3 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4">
            <Skeleton className="h-4 w-28" />
            <SkeletonLine className="w-full" />
            <SkeletonLine className="w-4/5" />
          </div>
        </aside>
      </div>
      <span className="sr-only">页面内容加载中，请稍候…</span>
    </div>
  );
}

/**
 * 帖子详情阅读页等尺寸骨架（对齐 ReadingShell max-w-4xl）。
 */
export function SkeletonTopicDetailPage() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="帖子详情加载中"
      className="mx-auto w-full max-w-4xl space-y-5 px-3 py-6 sm:px-6"
    >
      <div className="space-y-4 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-6">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-4 w-24" />
        </div>
        <Skeleton className="h-7 w-4/5" />
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-20" />
        </div>
        <div className="space-y-2.5 pt-2">
          <SkeletonLine className="w-full" />
          <SkeletonLine className="w-11/12" />
          <SkeletonLine className="w-full" />
          <SkeletonLine className="w-2/3" />
        </div>
      </div>

      <div className="divide-y divide-[var(--hp-divider)] rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]">
        <div className="px-5 py-3.5">
          <Skeleton className="h-4 w-24" />
        </div>
        <SkeletonReplyRow />
        <SkeletonReplyRow />
        <SkeletonReplyRow />
      </div>
      <span className="sr-only">帖子内容加载中，请稍候…</span>
    </div>
  );
}

/**
 * 公开个人主页 / 商家主页等尺寸骨架（对齐 ProfileShell max-w-5xl）。
 */
export function SkeletonProfilePage() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="主页内容加载中"
      className="mx-auto w-full max-w-5xl space-y-5 px-3 py-6 sm:px-6"
    >
      <div className="flex flex-col gap-4 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Skeleton className="h-16 w-16 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-4 w-64 max-w-[60vw]" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-4 w-24" />
            </div>
          </div>
        </div>
        <Skeleton className="h-9 w-24 rounded-[var(--hp-radius-md)]" />
      </div>

      <SkeletonTopicList count={4} />
      <span className="sr-only">主页内容加载中，请稍候…</span>
    </div>
  );
}

/**
 * 管理后台九分组工作台等尺寸骨架（对齐 AdminShell max-w-[85rem]）。
 */
export function SkeletonAdminWorkbench() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="管理后台加载中"
      className="mx-auto w-full max-w-[85rem] px-3 py-5 sm:px-6"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <aside className="hidden space-y-2 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3 lg:block">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-8 w-full rounded-[var(--hp-radius-md)]" />
          ))}
        </aside>

        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="space-y-2 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4"
              >
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-7 w-12" />
              </div>
            ))}
          </div>

          <div className="divide-y divide-[var(--hp-divider)] rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]">
            <div className="flex items-center justify-between px-4 py-3.5">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-8 w-24 rounded-[var(--hp-radius-md)]" />
            </div>
            {Array.from({ length: 6 }).map((_, index) => (
              <SkeletonTableRow key={index} columns={5} />
            ))}
          </div>
        </div>
      </div>
      <span className="sr-only">管理后台数据加载中，请稍候…</span>
    </div>
  );
}
