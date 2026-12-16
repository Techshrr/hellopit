"use client";

import { Toaster as SonnerToaster, toast } from "sonner";

export { toast };

/**
 * 全局轻提示容器（基于 Sonner），绑定语义化 Design Tokens。
 */
export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-right"
      closeButton
      toastOptions={{
        style: {
          background: "var(--hp-surface-elevated)",
          color: "var(--hp-text-primary)",
          border: "1px solid var(--hp-border)",
          borderRadius: "var(--hp-radius-lg)",
          boxShadow: "var(--hp-shadow-md)",
          fontSize: "13px",
        },
        classNames: {
          title: "font-medium text-[var(--hp-text-primary)]",
          description: "text-xs text-[var(--hp-text-secondary)]",
          closeButton:
            "!border-[var(--hp-border)] !bg-[var(--hp-surface-sunken)] !text-[var(--hp-text-muted)] hover:!text-[var(--hp-text-primary)]",
        },
      }}
    />
  );
}
