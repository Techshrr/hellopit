"use client";

import * as React from "react";
import { Search } from "lucide-react";
import {
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicModerationLogItem } from "@/modules/moderation";
import {
  formatAccountRole,
  formatAuditStateSummary,
  formatDateTimeCn,
  formatModerationAction,
  formatModerationTargetType,
} from "@/shared/copy/labels";

export function StatusIndicator({
  tone = "neutral",
  label,
  className,
}: {
  tone?: "success" | "warning" | "error" | "info" | "neutral";
  label: string;
  className?: string;
}) {
  const dotCls =
    tone === "success"
      ? "bg-[var(--hp-success-fg)]"
      : tone === "warning"
        ? "bg-[var(--hp-warning-fg)]"
        : tone === "error"
          ? "bg-[var(--hp-error-fg)]"
          : tone === "info"
            ? "bg-[var(--hp-info-fg)]"
            : "bg-[var(--hp-text-muted)]";

  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-[var(--hp-text-secondary)]", className)}>
      <span className={cn("h-2 w-2 rounded-full", dotCls)} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export interface StatMetricItem {
  label: string;
  value: React.ReactNode;
  hint?: string;
}

export function StatisticsPanel({
  items,
  className,
}: {
  items: StatMetricItem[];
  className?: string;
}) {
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", className)}>
      {items.map((item, idx) => (
        <div
          key={`${item.label}-${idx}`}
          className="rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-4 py-3"
        >
          <div className="text-xs text-[var(--hp-text-muted)]">{item.label}</div>
          <div className="mt-1 text-lg font-semibold text-[var(--hp-text-primary)] tabular-nums">
            {item.value}
          </div>
          {item.hint ? <div className="mt-0.5 text-[11px] text-[var(--hp-text-muted)]">{item.hint}</div> : null}
        </div>
      ))}
    </div>
  );
}

export function FilterBar({
  children,
  actions,
  className,
}: {
  children: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-3.5 py-2.5",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SearchPanel({
  value,
  onChange,
  onSubmit,
  placeholder = "输入关键词搜索...",
  submitLabel = "搜索",
  loading = false,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  placeholder?: string;
  submitLabel?: string;
  loading?: boolean;
  className?: string;
}) {
  return (
    <form onSubmit={onSubmit} className={cn("flex items-center gap-2", className)}>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        leadingIcon={<Search className="h-3.5 w-3.5" aria-hidden="true" />}
        className="flex-1"
      />
      <Button type="submit" size="md" loading={loading}>
        {submitLabel}
      </Button>
    </form>
  );
}

export interface AdminColumn<T> {
  key: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  className?: string;
}

export function AdminDataTable<T>({
  columns,
  rows,
  rowKey,
  emptyText = "暂无数据记录。",
  className,
}: {
  columns: AdminColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  emptyText?: string;
  className?: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-[var(--hp-radius-lg)] border border-dashed border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/50 px-4 py-8 text-center text-xs text-[var(--hp-text-muted)]">
        {emptyText}
      </div>
    );
  }

  return (
    <Table className={className}>
      <TableHeader>
        <TableRow>
          {columns.map((col) => (
            <TableHead key={col.key} className={col.className}>
              {col.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => (
          <TableRow key={rowKey(row, index)}>
            {columns.map((col) => (
              <TableCell key={col.key} className={col.className}>
                {col.cell(row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function AuditLogViewer({
  logs,
  emptyText = "暂无治理审计日志。",
  className,
}: {
  logs: PublicModerationLogItem[];
  emptyText?: string;
  className?: string;
}) {
  return (
    <AdminDataTable
      className={className}
      rows={logs}
      rowKey={(log) => log.publicId}
      emptyText={emptyText}
      columns={[
        {
          key: "time",
          header: "时间",
          cell: (log) => (
            <span className="whitespace-nowrap text-xs text-[var(--hp-text-muted)] tabular-nums">
              {formatDateTimeCn(log.createdAt)}
            </span>
          ),
        },
        {
          key: "actor",
          header: "操作人",
          cell: (log) => (
            <div className="text-xs">
              <span className="font-medium">{log.actorUsername ?? log.actorDisplayName}</span>
              <Badge variant="subtle" className="ml-1.5" data-actor-role={log.actorRole}>
                {formatAccountRole(log.actorRole)}
              </Badge>
            </div>
          ),
        },
        {
          key: "action",
          header: "动作 / 对象",
          cell: (log) => (
            <div className="text-xs" data-audit-action={log.action} data-target-type={log.targetType}>
              <span className="font-medium">{formatModerationAction(log.action)}</span>
              <span className="ml-1.5 text-[var(--hp-text-muted)]">
                {formatModerationTargetType(log.targetType)} · <span className="font-mono">#{log.targetPublicId}</span>
              </span>
            </div>
          ),
        },
        {
          key: "reason",
          header: "原因与状态变更",
          cell: (log) => (
            <div className="max-w-md space-y-0.5 text-xs">
              <p className="text-[var(--hp-text-primary)]">{log.reason || "-"}</p>
              {log.beforeState || log.afterState ? (
                <p className="text-xs text-[var(--hp-text-muted)]">
                  {log.beforeState ? formatAuditStateSummary(log.beforeState) : "初始"}
                  {" → "}
                  {log.afterState ? formatAuditStateSummary(log.afterState) : "空"}
                </p>
              ) : null}
            </div>
          ),
        },
      ]}
    />
  );
}
