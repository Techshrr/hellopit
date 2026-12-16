"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog";
import { FormError, FormLabel } from "./form-field";
import { Input } from "./input";
import { Textarea } from "./textarea";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * 危险/关键操作二次确认弹窗，替代原生 `window.confirm`。
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText = "确认执行",
  cancelText = "取消",
  destructive = false,
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {destructive ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--hp-error-fg)]" aria-hidden="true" />
            ) : null}
            <span>{title}</span>
          </DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            {cancelText}
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "primary"}
            loading={loading}
            onClick={() => void onConfirm()}
          >
            {confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface PromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  label: string;
  placeholder?: string;
  initialValue?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  multiline?: boolean;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  loading?: boolean;
  onSubmit: (value: string) => void | Promise<void>;
}

function PromptDialogForm({
  title,
  description,
  label,
  placeholder,
  initialValue = "",
  required = true,
  minLength = 0,
  maxLength,
  multiline = false,
  confirmText = "提交",
  cancelText = "取消",
  destructive = false,
  loading = false,
  onCancel,
  onSubmit,
}: Omit<PromptDialogProps, "open" | "onOpenChange"> & { onCancel: () => void }) {
  const [value, setValue] = React.useState(initialValue);
  const [error, setError] = React.useState<string | null>(null);
  const inputId = React.useId();

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (required && !trimmed) {
      setError(`请输入${label}`);
      return;
    }
    if (minLength > 0 && trimmed.length > 0 && trimmed.length < minLength) {
      setError(`${label}至少需要 ${minLength} 个字符`);
      return;
    }
    if (maxLength && trimmed.length > maxLength) {
      setError(`${label}最多 ${maxLength} 个字符`);
      return;
    }
    setError(null);
    void onSubmit(trimmed);
  }

  return (
    <form onSubmit={handleFormSubmit}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
      </DialogHeader>
      <div className="mt-4 space-y-1.5">
        <FormLabel htmlFor={inputId} required={required}>
          {label}
        </FormLabel>
        {multiline ? (
          <Textarea
            id={inputId}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            placeholder={placeholder}
            maxLength={maxLength}
            error={Boolean(error)}
            rows={3}
            autoFocus
          />
        ) : (
          <Input
            id={inputId}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            placeholder={placeholder}
            maxLength={maxLength}
            error={Boolean(error)}
            autoFocus
          />
        )}
        <FormError>{error}</FormError>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          {cancelText}
        </Button>
        <Button type="submit" variant={destructive ? "destructive" : "primary"} loading={loading}>
          {confirmText}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * 带表单输入与内联校验的交互弹窗，全面替代原生 `window.prompt`。
 */
export function PromptDialog({ open, onOpenChange, ...props }: PromptDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {open ? (
          <PromptDialogForm
            key={props.initialValue ?? ""}
            {...props}
            onCancel={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
