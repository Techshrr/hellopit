import * as React from "react";
import { cn } from "@/design-system";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

/**
 * 多行文本输入框，支持等宽或正文排版与错误态反馈。
 */
export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        aria-invalid={error || undefined}
        className={cn(
          "min-h-[92px] w-full rounded-[var(--hp-radius-md)] border bg-[var(--hp-surface-elevated)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--hp-text-primary)] placeholder:font-normal placeholder:text-[var(--hp-text-subtle)]/75 transition-[border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-[var(--hp-surface-sunken)] disabled:text-[var(--hp-text-disabled)]",
          error
            ? "border-[var(--hp-error-border)] focus-visible:border-[var(--hp-error-fg)] focus-visible:ring-[var(--hp-error-fg)]/20"
            : "border-[var(--hp-border-strong)] hover:border-[var(--hp-text-subtle)] focus-visible:border-[var(--hp-focus)] focus-visible:ring-[var(--hp-focus)]/20",
          className
        )}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";
