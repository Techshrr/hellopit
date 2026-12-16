import * as React from "react";
import Link from "next/link";
import { cn } from "@/design-system";

export interface NavigationMenuItemData {
  key: string;
  label: string;
  href: string;
  active?: boolean;
  badge?: React.ReactNode;
}

export interface NavigationMenuProps {
  items: NavigationMenuItemData[];
  ariaLabel?: string;
  className?: string;
}

/**
 * 顶部紧凑横向导航菜单（支持下划线/药丸当前态指示）。
 */
export function NavigationMenu({
  items,
  ariaLabel = "主导航",
  className,
}: NavigationMenuProps) {
  return (
    <nav aria-label={ariaLabel} className={cn("flex items-center gap-1", className)}>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-[var(--hp-radius-md)] px-2.5 py-1.5 text-[13px] whitespace-nowrap transition-colors no-underline",
            item.active
              ? "bg-[var(--hp-secondary)] font-semibold text-[var(--hp-text-primary)]"
              : "font-medium text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          )}
        >
          <span>{item.label}</span>
          {item.badge}
        </Link>
      ))}
    </nav>
  );
}
