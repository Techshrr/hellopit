import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/design-system";

const avatarVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--hp-border)] bg-[var(--hp-surface-secondary)] font-semibold text-[var(--hp-text-secondary)] select-none overflow-hidden",
  {
    variants: {
      size: {
        xs: "h-5 w-5 text-[10px]",
        sm: "h-7 w-7 text-xs",
        md: "h-9 w-9 text-sm",
        lg: "h-12 w-12 text-base",
        xl: "h-14 w-14 text-lg",
      },
    },
    defaultVariants: {
      size: "sm",
    },
  }
);

export interface AvatarProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof avatarVariants> {
  name?: string | null;
  src?: string | null;
}

export function Avatar({ name, src, size, className, ...props }: AvatarProps) {
  const initial = (name ?? "?").trim().slice(0, 1).toUpperCase() || "?";
  return (
    <span className={cn(avatarVariants({ size }), className)} aria-hidden={!name} {...props}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name ?? "用户头像"} className="h-full w-full object-cover" />
      ) : (
        <span>{initial}</span>
      )}
    </span>
  );
}
