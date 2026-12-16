import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/design-system";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface BreadcrumbProps {
  items: BreadcrumbItem[];
  className?: string;
}

/**
 * 面包屑导航，使用 `lucide-react` `ChevronRight` 分隔。
 */
export function Breadcrumb({ items, className }: BreadcrumbProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label="面包屑导航" className={cn("flex items-center flex-wrap gap-1 text-xs text-[var(--hp-text-muted)]", className)}>
      <ol className="flex items-center flex-wrap gap-1">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="inline-flex items-center gap-1">
              {idx > 0 ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--hp-text-subtle)]" aria-hidden="true" /> : null}
              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className="rounded-[var(--hp-radius-sm)] px-1 py-0.5 text-[var(--hp-text-muted)] transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)] no-underline"
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  aria-current={isLast ? "page" : undefined}
                  className={cn("px-1 py-0.5", isLast ? "font-medium text-[var(--hp-text-primary)]" : "text-[var(--hp-text-muted)]")}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
