"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/design-system";

export const Select = SelectPrimitive.Root;
export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

export const SelectTrigger = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> & {
    size?: "sm" | "md" | "lg";
    error?: boolean;
  }
>(({ className, children, size = "md", error, ...props }, ref) => {
  const heightCls = size === "sm" ? "h-8 px-2.5 text-[13px]" : size === "lg" ? "h-10.5 px-3.5 text-sm" : "h-9 px-3 text-sm";
  return (
    <SelectPrimitive.Trigger
      ref={ref}
      aria-invalid={error || undefined}
      className={cn(
        "flex w-full items-center justify-between gap-2 rounded-[var(--hp-radius-md)] border bg-[var(--hp-surface-elevated)] text-[var(--hp-text-primary)] transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--hp-text-subtle)] focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-[var(--hp-surface-sunken)] disabled:text-[var(--hp-text-disabled)] [&>span]:line-clamp-1 cursor-pointer",
        heightCls,
        error
          ? "border-[var(--hp-error-border)] focus-visible:border-[var(--hp-error-fg)] focus-visible:ring-[var(--hp-error-fg)]/20"
          : "border-[var(--hp-border-strong)] hover:border-[var(--hp-text-subtle)] focus-visible:border-[var(--hp-focus)] focus-visible:ring-[var(--hp-focus)]/20",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--hp-text-muted)]" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
});
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

export const SelectContent = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      position={position}
      className={cn(
        "relative z-50 max-h-72 min-w-[8rem] overflow-hidden rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-elevated)] text-[var(--hp-text-primary)] shadow-[var(--hp-shadow-md)]",
        position === "popper" &&
          "data-[side=bottom]:translate-y-1 data-[side=top]:-translate-y-1",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ScrollUpButton className="flex cursor-default items-center justify-center py-1 text-[var(--hp-text-muted)]">
        <ChevronUp className="h-3.5 w-3.5" />
      </SelectPrimitive.ScrollUpButton>
      <SelectPrimitive.Viewport
        className={cn(
          "p-1",
          position === "popper" && "w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <SelectPrimitive.ScrollDownButton className="flex cursor-default items-center justify-center py-1 text-[var(--hp-text-muted)]">
        <ChevronDown className="h-3.5 w-3.5" />
      </SelectPrimitive.ScrollDownButton>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

export const SelectItem = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      "relative flex w-full cursor-pointer select-none items-center rounded-[var(--hp-radius-sm)] py-1.5 pl-7 pr-2.5 text-[13px] text-[var(--hp-text-primary)] outline-none focus:bg-[var(--hp-surface-hover)] data-[disabled]:pointer-events-none data-[disabled]:opacity-45",
      className
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center text-[var(--hp-accent)]">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-3.5 w-3.5" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

export interface NativeSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  selectSize?: "sm" | "md" | "lg";
  error?: boolean;
}

/**
 * 原生 `<select>` 语义封装，适用于表单直提交与高密度筛选场景。
 */
export const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, selectSize = "md", error, children, ...props }, ref) => {
    const heightCls =
      selectSize === "sm" ? "h-8 px-2.5 text-[13px]" : selectSize === "lg" ? "h-10.5 px-3.5 text-sm" : "h-9 px-3 text-sm";
    return (
      <select
        ref={ref}
        aria-invalid={error || undefined}
        className={cn(
          "w-full rounded-[var(--hp-radius-md)] border bg-[var(--hp-surface-elevated)] text-[var(--hp-text-primary)] transition-[border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-[var(--hp-surface-sunken)] disabled:text-[var(--hp-text-disabled)]",
          heightCls,
          error
            ? "border-[var(--hp-error-border)] focus-visible:border-[var(--hp-error-fg)] focus-visible:ring-[var(--hp-error-fg)]/20"
            : "border-[var(--hp-border-strong)] hover:border-[var(--hp-text-subtle)] focus-visible:border-[var(--hp-focus)] focus-visible:ring-[var(--hp-focus)]/20",
          className
        )}
        {...props}
      >
        {children}
      </select>
    );
  }
);
NativeSelect.displayName = "NativeSelect";
