import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/design-system";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--hp-radius-sm)] border font-medium leading-none transition-colors",
  {
    variants: {
      variant: {
        neutral:
          "border-[var(--hp-border)] bg-[var(--hp-surface-secondary)] text-[var(--hp-text-secondary)]",
        subtle:
          "border-transparent bg-[var(--hp-surface-secondary)] text-[var(--hp-text-muted)]",
        primary:
          "border-[var(--hp-primary)] bg-[var(--hp-primary)] text-[var(--hp-primary-fg)]",
        accent:
          "border-transparent bg-[var(--hp-accent-soft)] text-[var(--hp-accent-fg)]",
        success:
          "border-[var(--hp-success-border)] bg-[var(--hp-success-bg)] text-[var(--hp-success-fg)]",
        warning:
          "border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)] text-[var(--hp-warning-fg)]",
        trade:
          "border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)] text-[var(--hp-warning-fg)]",
        error:
          "border-[var(--hp-error-border)] bg-[var(--hp-error-bg)] text-[var(--hp-error-fg)]",
        danger:
          "border-[var(--hp-error-border)] bg-[var(--hp-error-bg)] text-[var(--hp-error-fg)]",
        info: "border-[var(--hp-info-border)] bg-[var(--hp-info-bg)] text-[var(--hp-info-fg)]",
        outline:
          "border-[var(--hp-border-strong)] bg-transparent text-[var(--hp-text-secondary)]",
      },
      size: {
        sm: "px-1.5 py-0.5 text-[11px]",
        md: "px-2 py-1 text-xs",
      },
    },
    defaultVariants: {
      variant: "neutral",
      size: "sm",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}

export interface TagProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Tag({ className, variant = "outline", size = "sm", ...props }: TagProps) {
  return (
    <span
      className={cn(badgeVariants({ variant, size }), "rounded-full px-2.5", className)}
      {...props}
    />
  );
}
