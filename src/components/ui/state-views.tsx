import * as React from "react";
import { AlertCircle, Inbox } from "lucide-react";
import { cn } from "@/design-system";
import { Spinner } from "./skeleton";

export interface StateViewProps {
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}

/**
 * 统一空状态视图。
 */
export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
  compact = false,
}: StateViewProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[var(--hp-radius-lg)] border border-dashed border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/55 text-center",
        compact ? "px-4 py-6" : "px-6 py-10",
        className
      )}
    >
      <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--hp-border)] bg-[var(--hp-surface-elevated)] text-[var(--hp-text-muted)]">
        {icon ?? <Inbox className="h-4 w-4" />}
      </div>
      <h3 className="text-sm font-medium text-[var(--hp-text-primary)]">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--hp-text-muted)]">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/**
 * 统一异常 / 失败状态视图。
 */
export function ErrorState({
  title,
  description,
  icon,
  action,
  className,
  compact = false,
}: StateViewProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-[var(--hp-radius-lg)] border border-[var(--hp-error-border)] bg-[var(--hp-error-bg)] text-center text-[var(--hp-error-fg)]",
        compact ? "px-4 py-5" : "px-6 py-9",
        className
      )}
    >
      <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--hp-error-border)] bg-[var(--hp-surface-elevated)]/80">
        {icon ?? <AlertCircle className="h-4 w-4" />}
      </div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-md text-xs leading-relaxed opacity-90">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/**
 * 统一加载中占位视图。
 */
export function LoadingState({
  label = "正在加载...",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-2 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-4 py-8 text-xs text-[var(--hp-text-muted)]",
        className
      )}
    >
      <Spinner size="sm" />
      <span>{label}</span>
    </div>
  );
}
