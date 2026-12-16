import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/design-system";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--hp-radius-md)] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hp-focus)] disabled:pointer-events-none disabled:opacity-55 active:enabled:scale-[0.98] cursor-pointer select-none no-underline",
  {
    variants: {
      variant: {
        primary:
          "border border-[var(--hp-primary)] bg-[var(--hp-primary)] text-[var(--hp-primary-fg)] hover:bg-[var(--hp-primary-hover)] hover:border-[var(--hp-primary-hover)]",
        secondary:
          "border border-[var(--hp-border)] bg-[var(--hp-secondary)] text-[var(--hp-secondary-fg)] hover:bg-[var(--hp-secondary-hover)]",
        outline:
          "border border-[var(--hp-border-strong)] bg-[var(--hp-surface-elevated)] text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]",
        ghost:
          "border border-transparent bg-transparent text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]",
        destructive:
          "border border-[var(--hp-error-border)] bg-[var(--hp-error-bg)] text-[var(--hp-error-fg)] hover:brightness-95 dark:hover:brightness-110",
        link: "border-none bg-transparent p-0 h-auto text-[var(--hp-accent)] hover:text-[var(--hp-accent-hover)] hover:underline underline-offset-4 active:scale-100",
      },
      size: {
        xs: "h-7 px-2.5 text-[11px]",
        sm: "h-8 px-2.5 text-xs",
        md: "h-9 px-3.5 text-[13px]",
        lg: "h-10 px-4 text-sm",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, disabled, children, type, ...props }, ref) => {
    if (asChild) {
      return (
        <Slot
          ref={ref as React.Ref<HTMLElement>}
          className={cn(buttonVariants({ variant, size, className }))}
          {...props}
        >
          {children}
        </Slot>
      );
    }

    return (
      <button
        ref={ref}
        type={type ?? "button"}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" /> : null}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label">,
    VariantProps<typeof buttonVariants> {
  "aria-label": string;
  loading?: boolean;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ className, variant = "outline", size = "sm", loading = false, disabled, children, type, ...props }, ref) => {
    const iconSizeClass =
      size === "xs" ? "w-7 px-0" : size === "lg" ? "w-10 px-0" : size === "md" ? "w-9 px-0" : "w-8 px-0";
    return (
      <button
        ref={ref}
        type={type ?? "button"}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(buttonVariants({ variant, size }), iconSizeClass, className)}
        {...props}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : children}
      </button>
    );
  }
);
IconButton.displayName = "IconButton";
