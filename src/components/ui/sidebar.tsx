import * as React from "react";
import Link from "next/link";
import { cn } from "@/design-system";

export interface SidebarNavItem {
  key: string;
  label: string;
  href: string;
  active?: boolean;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
}

export function Sidebar({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLElement>) {
  return (
    <aside className={cn("space-y-4", className)} {...props}>
      {children}
    </aside>
  );
}

export function SidebarSection({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]",
        className
      )}
    >
      {title ? (
        <div className="flex items-center justify-between border-b border-[var(--hp-divider)] px-3.5 py-2.5">
          <h2 className="text-xs font-semibold tracking-wide text-[var(--hp-text-secondary)]">{title}</h2>
          {action}
        </div>
      ) : null}
      <div className="p-3">{children}</div>
    </section>
  );
}

export function SidebarNav({
  items,
  ariaLabel = "侧边导航",
  className,
}: {
  items: SidebarNavItem[];
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <nav aria-label={ariaLabel} className={cn("space-y-0.5", className)}>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "flex items-center justify-between gap-2 rounded-[var(--hp-radius-md)] px-2.5 py-1.5 text-[13px] transition-colors no-underline",
            item.active
              ? "bg-[var(--hp-secondary)] font-medium text-[var(--hp-text-primary)]"
              : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {item.icon ? <span className="shrink-0 text-[var(--hp-text-muted)]">{item.icon}</span> : null}
            <span className="truncate">{item.label}</span>
          </span>
          {item.badge}
        </Link>
      ))}
    </nav>
  );
}
