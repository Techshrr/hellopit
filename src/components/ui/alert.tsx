import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/design-system";

export const alertVariants = cva(
  "flex items-start gap-2.5 rounded-[var(--hp-radius-md)] border px-3.5 py-2.5 text-[13px] leading-relaxed",
  {
    variants: {
      variant: {
        info: "border-[var(--hp-info-border)] bg-[var(--hp-info-bg)] text-[var(--hp-info-fg)]",
        success: "border-[var(--hp-success-border)] bg-[var(--hp-success-bg)] text-[var(--hp-success-fg)]",
        warning: "border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)] text-[var(--hp-warning-fg)]",
        error: "border-[var(--hp-error-border)] bg-[var(--hp-error-bg)] text-[var(--hp-error-fg)]",
        neutral: "border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] text-[var(--hp-text-secondary)]",
      },
    },
    defaultVariants: {
      variant: "info",
    },
  }
);

const ALERT_ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  neutral: Info,
} as const;

export interface AlertProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title">,
    VariantProps<typeof alertVariants> {
  title?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

/**
 * 语义化页面提示条（Info / Success / Warning / Error / Neutral）。
 */
export function Alert({
  className,
  variant = "info",
  title,
  icon,
  action,
  children,
  ...props
}: AlertProps) {
  const IconComp = ALERT_ICONS[variant ?? "info"];
  return (
    <div
      role={variant === "error" || variant === "warning" ? "alert" : "status"}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      <span className="mt-0.5 shrink-0" aria-hidden="true">
        {icon ?? <IconComp className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        {title ? <div className="font-semibold">{title}</div> : null}
        {children ? <div className="opacity-95">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
