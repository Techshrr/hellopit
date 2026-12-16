import type * as React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/design-system";

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-secondary)]",
        className
      )}
      {...props}
    />
  );
}

export function Spinner({
  size = "md",
  label = "加载中",
  className,
}: {
  size?: "sm" | "md" | "lg";
  label?: string;
  className?: string;
}) {
  const sizeClass = size === "sm" ? "h-3.5 w-3.5" : size === "lg" ? "h-6 w-6" : "h-4 w-4";
  return (
    <span role="status" aria-label={label} className={cn("inline-flex items-center gap-1.5", className)}>
      <Loader2 className={cn("animate-spin text-[var(--hp-accent)]", sizeClass)} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function Progress({
  value,
  max = 100,
  label,
  className,
}: {
  value: number;
  max?: number;
  label?: string;
  className?: string;
}) {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.min(100, Math.max(0, (value / safeMax) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(pct)}
      className={cn(
        "h-2 w-full overflow-hidden rounded-full bg-[var(--hp-surface-secondary)]",
        className
      )}
    >
      <div
        className="h-full rounded-full bg-[var(--hp-accent)] transition-[width] duration-200 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
