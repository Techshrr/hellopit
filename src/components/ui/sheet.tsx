"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/design-system";

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetPortal = DialogPrimitive.Portal;

export const SheetOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn("fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] transition-opacity", className)}
    {...props}
  />
));
SheetOverlay.displayName = DialogPrimitive.Overlay.displayName;

const SHEET_SIDES = {
  left: "inset-y-0 left-0 h-full w-72 border-r data-[state=open]:animate-[hp-sheet-in-left_220ms_var(--hp-ease-drawer)]",
  right: "inset-y-0 right-0 h-full w-80 max-w-[85vw] border-l data-[state=open]:animate-[hp-sheet-in-right_220ms_var(--hp-ease-drawer)]",
  top: "inset-x-0 top-0 border-b data-[state=open]:animate-[hp-sheet-in-top_220ms_var(--hp-ease-drawer)]",
  bottom: "inset-x-0 bottom-0 border-t data-[state=open]:animate-[hp-sheet-in-bottom_220ms_var(--hp-ease-drawer)]",
} as const;

export interface SheetContentProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  side?: keyof typeof SHEET_SIDES;
  hideClose?: boolean;
}

/**
 * 侧边抽屉面板（用于移动端导航与详情辅助面板）。
 */
export const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ side = "right", hideClose = false, className, children, ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed z-50 flex flex-col border-[var(--hp-border)] bg-[var(--hp-surface-elevated)] p-4 text-[var(--hp-text-primary)] shadow-[var(--hp-shadow-lg)] focus:outline-none",
        SHEET_SIDES[side],
        className
      )}
      {...props}
    >
      {children}
      {!hideClose ? (
        <DialogPrimitive.Close
          aria-label="关闭抽屉"
          className="absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-[var(--hp-radius-md)] text-[var(--hp-text-muted)] transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--hp-focus)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </DialogPrimitive.Close>
      ) : null}
    </DialogPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = "SheetContent";

export function SheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col space-y-1 pr-6 pb-3 border-b border-[var(--hp-divider)]", className)} {...props} />;
}

export const SheetTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-sm font-semibold text-[var(--hp-text-primary)]", className)}
    {...props}
  />
));
SheetTitle.displayName = "SheetTitle";
