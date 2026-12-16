import * as React from "react";
import { Download, FileText } from "lucide-react";
import { cn } from "@/design-system";

export interface FileAttachmentProps {
  name: string;
  sizeLabel?: string;
  mimeType?: string;
  href?: string;
  download?: boolean;
  action?: React.ReactNode;
  className?: string;
}

/**
 * 文件附件摘要条目：统一文件名、大小、类型图标与下载动作展示。
 */
export function FileAttachment({
  name,
  sizeLabel,
  mimeType,
  href,
  download = true,
  action,
  className,
}: FileAttachmentProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/60 px-3 py-2",
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface-elevated)] text-[var(--hp-text-secondary)]">
          <FileText className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-[var(--hp-text-primary)]">{name}</p>
          {sizeLabel || mimeType ? (
            <p className="truncate text-[11px] text-[var(--hp-text-muted)]">
              {[mimeType, sizeLabel].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
      </div>
      {action ? (
        <div className="shrink-0">{action}</div>
      ) : href ? (
        <a
          href={href}
          download={download}
          className="inline-flex shrink-0 items-center gap-1 rounded-[var(--hp-radius-sm)] border border-[var(--hp-border-strong)] bg-[var(--hp-surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--hp-text-primary)] transition-colors hover:bg-[var(--hp-surface-hover)] no-underline"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>下载</span>
        </a>
      ) : null}
    </div>
  );
}
