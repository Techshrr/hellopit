"use client";

import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/design-system";

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  options: ComboboxOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  error?: boolean;
  className?: string;
  id?: string;
  dataTestId?: string;
}

/**
 * 可搜索组合选择器（基于 Popover + 键盘/筛选列表），适用于长列表节点或成员选择。
 */
export function Combobox({
  options,
  value,
  onValueChange,
  placeholder = "请选择...",
  searchPlaceholder = "搜索选项...",
  emptyText = "无匹配结果",
  disabled = false,
  error = false,
  className,
  id,
  dataTestId,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const listboxId = React.useId();

  const selectedOption = React.useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const filteredOptions = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.description?.toLowerCase().includes(q) ?? false)
    );
  }, [options, query]);

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          data-testid={dataTestId}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-invalid={error || undefined}
          disabled={disabled}
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-[var(--hp-radius-md)] border bg-[var(--hp-surface-elevated)] px-3 text-[13px] transition-[border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-[var(--hp-surface-sunken)] disabled:text-[var(--hp-text-disabled)] cursor-pointer",
            error
              ? "border-[var(--hp-error-border)] focus-visible:border-[var(--hp-error-fg)] focus-visible:ring-[var(--hp-error-fg)]/20"
              : "border-[var(--hp-border-strong)] hover:border-[var(--hp-text-subtle)] focus-visible:border-[var(--hp-focus)] focus-visible:ring-[var(--hp-focus)]/20",
            className
          )}
        >
          <span className={cn("truncate", selectedOption ? "text-[var(--hp-text-primary)]" : "text-[var(--hp-text-subtle)]")}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--hp-text-muted)]" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          className="z-50 w-[var(--radix-popover-trigger-width)] min-w-[220px] rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-elevated)] p-1.5 text-[var(--hp-text-primary)] shadow-[var(--hp-shadow-md)]"
        >
          <div className="mb-1 flex items-center gap-2 border-b border-[var(--hp-divider)] px-2 pb-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--hp-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-xs text-[var(--hp-text-primary)] placeholder:text-[var(--hp-text-muted)] focus-visible:outline-none"
            />
          </div>
          <div id={listboxId} role="listbox" className="max-h-56 overflow-y-auto py-0.5">
            {filteredOptions.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-[var(--hp-text-muted)]">{emptyText}</p>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onClick={() => {
                      onValueChange?.(opt.value);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-[var(--hp-radius-sm)] px-2 py-1.5 text-left text-[13px] transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-45",
                      isSelected
                        ? "bg-[var(--hp-accent-soft)] text-[var(--hp-accent)] font-medium"
                        : "text-[var(--hp-text-primary)] hover:bg-[var(--hp-surface-hover)]"
                    )}
                  >
                    <Check className={cn("h-3.5 w-3.5 shrink-0", isSelected ? "opacity-100" : "opacity-0")} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{opt.label}</span>
                      {opt.description ? (
                        <span className="block truncate text-xs font-normal text-[var(--hp-text-muted)]">
                          {opt.description}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
