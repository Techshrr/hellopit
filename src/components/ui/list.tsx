import * as React from "react";
import { cn } from "@/design-system";

export interface ListProps extends React.HTMLAttributes<HTMLUListElement> {
  divided?: boolean;
}

/**
 * 紧凑信息列表容器（以细分割线组织高信息密度条目，避免卡片堆砌）。
 */
export function List({ className, divided = true, ...props }: ListProps) {
  return (
    <ul
      className={cn(
        divided && "divide-y divide-[var(--hp-divider)]",
        className
      )}
      {...props}
    />
  );
}

export function ListItem({ className, ...props }: React.LiHTMLAttributes<HTMLLIElement>) {
  return (
    <li
      className={cn(
        "px-3.5 py-2.5 transition-colors hover:bg-[var(--hp-surface-hover)]/60",
        className
      )}
      {...props}
    />
  );
}
