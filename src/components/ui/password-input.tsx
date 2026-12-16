"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/design-system";
import { Input, type InputProps } from "./input";

export interface PasswordInputProps extends Omit<InputProps, "type" | "trailingElement"> {
  toggleLabelShow?: string;
  toggleLabelHide?: string;
}

/**
 * 带显隐切换能力的标准密码输入框，支持键盘焦点访问与统一表单高度规范。
 */
export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  (
    {
      className,
      toggleLabelShow = "显示密码",
      toggleLabelHide = "隐藏密码",
      disabled,
      ...props
    },
    ref
  ) => {
    const [visible, setVisible] = React.useState(false);

    return (
      <Input
        ref={ref}
        type={visible ? "text" : "password"}
        disabled={disabled}
        className={cn("pr-10", className)}
        trailingElement={
          <button
            type="button"
            tabIndex={disabled ? -1 : 0}
            disabled={disabled}
            aria-label={visible ? toggleLabelHide : toggleLabelShow}
            aria-pressed={visible}
            onClick={() => setVisible((prev) => !prev)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--hp-radius-sm)] text-[var(--hp-text-muted)] transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-focus)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            {visible ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        }
        {...props}
      />
    );
  }
);
PasswordInput.displayName = "PasswordInput";
