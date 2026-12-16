"use client";

import * as React from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import { cn } from "@/design-system";
import { IconButton } from "./button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./sheet";

export interface MobileNavLink {
  key: string;
  label: string;
  href: string;
  active?: boolean;
  icon?: React.ReactNode;
}

export interface MobileNavigationProps {
  title?: string;
  links: MobileNavLink[];
  footer?: React.ReactNode;
  triggerLabel?: string;
  className?: string;
}

/**
 * 移动端抽屉导航（基于 Sheet/Radix Dialog），不挤占移动端主栏空间。
 */
export function MobileNavigation({
  title = "导航菜单",
  links,
  footer,
  triggerLabel = "打开导航菜单",
  className,
}: MobileNavigationProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <IconButton
          variant="ghost"
          size="sm"
          aria-label={triggerLabel}
          className={cn("h-10 w-10 md:hidden", className)}
        >
          <Menu className="h-5 w-5" />
        </IconButton>
      </SheetTrigger>
      <SheetContent side="left" className="w-72">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <nav aria-label={title} className="mt-3 flex-1 space-y-1 overflow-y-auto">
          {links.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => setOpen(false)}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-[var(--hp-radius-md)] px-3 py-2 text-sm transition-colors no-underline",
                item.active
                  ? "bg-[var(--hp-secondary)] font-semibold text-[var(--hp-text-primary)]"
                  : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
              )}
            >
              {item.icon ? <span className="shrink-0 text-[var(--hp-text-muted)]">{item.icon}</span> : null}
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
        {footer ? (
          <div className="mt-4 border-t border-[var(--hp-divider)] pt-3">{footer}</div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
