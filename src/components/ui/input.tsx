import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/design-system";

export const inputVariants = cva(
  "w-full rounded-[var(--hp-radius-md)] border bg-[var(--hp-surface-elevated)] text-[var(--hp-text-primary)] placeholder:font-normal placeholder:text-[var(--hp-text-subtle)]/75 transition-[border-color,box-shadow,background-color] duration-150 focus-visible:outline-none focus-visible:border-[var(--hp-focus)] focus-visible:ring-2 focus-visible:ring-[var(--hp-focus)]/20 disabled:cursor-not-allowed disabled:bg-[var(--hp-surface-sunken)] disabled:text-[var(--hp-text-disabled)]",
  {
    variants: {
      size: {
        sm: "h-8 px-2.5 text-[13px]",
        md: "h-9 px-3 text-sm",
        lg: "h-10.5 px-3.5 text-sm",
      },
      invalid: {
        true: "border-[var(--hp-error-border)] focus-visible:border-[var(--hp-error-fg)] focus-visible:ring-[var(--hp-error-fg)]/20",
        false: "border-[var(--hp-border-strong)] hover:border-[var(--hp-text-subtle)]",
      },
    },
    defaultVariants: {
      size: "md",
      invalid: false,
    },
  }
);

export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size">,
    VariantProps<typeof inputVariants> {
  leadingIcon?: React.ReactNode;
  trailingElement?: React.ReactNode;
  error?: boolean;
}

/**
 * 标准单行输入框，支持尺寸变体、前后插槽与校验错误态。
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, size, invalid, error, leadingIcon, trailingElement, type = "text", ...props }, ref) => {
    const isInvalid = Boolean(error ?? invalid);

    if (leadingIcon || trailingElement) {
      return (
        <div className="relative flex items-center w-full">
          {leadingIcon ? (
            <span className="pointer-events-none absolute left-2.5 flex items-center text-[var(--hp-text-muted)]">
              {leadingIcon}
            </span>
          ) : null}
          <input
            ref={ref}
            type={type}
            aria-invalid={isInvalid || undefined}
            className={cn(
              inputVariants({ size, invalid: isInvalid }),
              leadingIcon && "pl-8",
              trailingElement && "pr-9",
              className
            )}
            {...props}
          />
          {trailingElement ? (
            <span className="absolute right-2 flex items-center text-[var(--hp-text-muted)]">
              {trailingElement}
            </span>
          ) : null}
        </div>
      );
    }

    return (
      <input
        ref={ref}
        type={type}
        aria-invalid={isInvalid || undefined}
        className={cn(inputVariants({ size, invalid: isInvalid }), className)}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";
