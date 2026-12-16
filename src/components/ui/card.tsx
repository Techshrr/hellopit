import * as React from "react";
import { cn } from "@/design-system";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "elevated" | "sunken" | "flat";
}

export function Card({ className, variant = "default", ...props }: CardProps) {
  const variantCls =
    variant === "elevated"
      ? "border-[var(--hp-border)] bg-[var(--hp-surface-elevated)] shadow-[var(--hp-shadow-sm)]"
      : variant === "sunken"
        ? "border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]"
        : variant === "flat"
          ? "border-[var(--hp-divider)] bg-transparent"
          : "border-[var(--hp-border)] bg-[var(--hp-surface)]";

  return (
    <div
      className={cn("rounded-[var(--hp-radius-lg)] border", variantCls, className)}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex flex-col space-y-1 border-b border-[var(--hp-divider)] px-4 py-3", className)}
      {...props}
    />
  );
}

export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  as?: "h1" | "h2" | "h3";
}

export function CardTitle({ as: Tag = "h2", className, ...props }: CardTitleProps) {
  return (
    <Tag
      className={cn("text-sm font-semibold leading-snug text-[var(--hp-text-primary)]", className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cn("text-xs leading-relaxed text-[var(--hp-text-muted)]", className)} {...props} />
  );
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-4", className)} {...props} />;
}

export function CardFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex items-center justify-between gap-3 border-t border-[var(--hp-divider)] px-4 py-3", className)}
      {...props}
    />
  );
}
