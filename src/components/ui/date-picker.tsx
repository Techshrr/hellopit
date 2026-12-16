import * as React from "react";
import { Calendar } from "lucide-react";
import { cn } from "@/design-system";

export interface DatePickerProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  size?: "sm" | "md" | "lg";
  error?: boolean;
}

/**
 * 语义化日期选择器，兼容受控文本与原生 `<input type="date">` 键盘/移动端操作。
 */
export const DatePicker = React.forwardRef<HTMLInputElement, DatePickerProps>(
  ({ className, size = "md", error, ...props }, ref) => {
    const heightCls = size === "sm" ? "h-8 text-xs" : size === "lg" ? "h-10 text-sm" : "h-9 text-[13px]";
    return (
      <div className="relative flex items-center w-full">
        <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--hp-text-muted)]" />
        <input
          ref={ref}
          type="date"
          aria-invalid={error || undefined}
          className={cn(
            "w-full rounded-[var(--hp-radius-md)] border bg-[var(--hp-surface-elevated)] pl-8 pr-3 text-[var(--hp-text-primary)] tabular-nums transition-[border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-[var(--hp-surface-sunken)] disabled:text-[var(--hp-text-disabled)]",
            heightCls,
            error
              ? "border-[var(--hp-error-border)] focus-visible:border-[var(--hp-error-fg)] focus-visible:ring-[var(--hp-error-fg)]/20"
              : "border-[var(--hp-border-strong)] hover:border-[var(--hp-text-subtle)] focus-visible:border-[var(--hp-focus)] focus-visible:ring-[var(--hp-focus)]/20",
            className
          )}
          {...props}
        />
      </div>
    );
  }
);
DatePicker.displayName = "DatePicker";
