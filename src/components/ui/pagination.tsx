import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/design-system";
import { buttonVariants } from "./button";

export interface PaginationProps {
  page: number;
  totalPages: number;
  buildHref?: (targetPage: number) => string;
  onPageChange?: (targetPage: number) => void;
  className?: string;
}

/**
 * 统一分页器：支持 SSR 链接导航或客户端回调模式。
 */
export function Pagination({
  page,
  totalPages,
  buildHref,
  onPageChange,
  className,
}: PaginationProps) {
  if (totalPages <= 1) return null;

  const prevDisabled = page <= 1;
  const nextDisabled = page >= totalPages;

  const renderControl = (targetPage: number, label: React.ReactNode, disabled: boolean, ariaLabel: string) => {
    const cls = cn(
      buttonVariants({ variant: "outline", size: "sm" }),
      "gap-1",
      disabled && "pointer-events-none opacity-45"
    );

    if (buildHref && !disabled) {
      return (
        <Link href={buildHref(targetPage)} aria-label={ariaLabel} className={cls}>
          {label}
        </Link>
      );
    }

    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={() => onPageChange?.(targetPage)}
        className={cls}
      >
        {label}
      </button>
    );
  };

  return (
    <nav aria-label="分页导航" className={cn("flex items-center justify-between gap-3 pt-2", className)}>
      {renderControl(
        Math.max(1, page - 1),
        <>
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>上一页</span>
        </>,
        prevDisabled,
        "上一页"
      )}
      <span className="text-xs font-medium text-[var(--hp-text-muted)] tabular-nums">
        第 {page} / {totalPages} 页
      </span>
      {renderControl(
        Math.min(totalPages, page + 1),
        <>
          <span>下一页</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </>,
        nextDisabled,
        "下一页"
      )}
    </nav>
  );
}
