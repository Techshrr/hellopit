import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/design-system";

const avatarVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full border font-semibold select-none overflow-hidden",
  {
    variants: {
      size: {
        xs: "h-5 w-5 text-[11px]",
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

const AVATAR_TONES = [
  "border-[#cbe3de] bg-[#e7f4f1] text-[#0d5750] dark:border-[#24534d] dark:bg-[#193532] dark:text-[#7ce0d2]",
  "border-[#e8d5b5] bg-[#fdf5e6] text-[#8a460b] dark:border-[#5b4120] dark:bg-[#312516] dark:text-[#fcd34d]",
  "border-[#cbdcf0] bg-[#eef5fc] text-[#174a7e] dark:border-[#2b4867] dark:bg-[#1a2b3d] dark:text-[#7dd3fc]",
  "border-[#d9d2e9] bg-[#f4f1fa] text-[#533688] dark:border-[#473866] dark:bg-[#272038] dark:text-[#d8b4fe]",
  "border-[#c8e4d4] bg-[#ecf8f1] text-[#0b5c3e] dark:border-[#24503c] dark:bg-[#163125] dark:text-[#6ee7b7]",
  "border-[var(--hp-border)] bg-[var(--hp-surface-secondary)] text-[var(--hp-text-secondary)]",
] as const;

function pickAvatarTone(name?: string | null): string {
  const key = (name ?? "").trim();
  if (!key) return AVATAR_TONES[AVATAR_TONES.length - 1]!;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

export interface AvatarProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof avatarVariants> {
  name?: string | null;
  src?: string | null;
}

export function Avatar({ name, src, size, className, ...props }: AvatarProps) {
  const initial = (name ?? "?").trim().slice(0, 1).toUpperCase() || "?";
  const toneClass = src ? "border-[var(--hp-border)] bg-[var(--hp-surface-secondary)]" : pickAvatarTone(name);
  return (
    <span className={cn(avatarVariants({ size }), toneClass, className)} aria-hidden={!name} {...props}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name ?? "用户头像"} className="h-full w-full object-cover" />
      ) : (
        <span>{initial}</span>
      )}
    </span>
  );
}
