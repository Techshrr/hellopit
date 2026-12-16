import * as React from "react";
import { cn } from "@/design-system";

export interface BlockquoteProps extends React.BlockquoteHTMLAttributes<HTMLQuoteElement> {
  author?: React.ReactNode;
}

/**
 * 引用块组件，用于楼层引用上下文、规则摘录或正文引述。
 */
export function Blockquote({ className, author, children, ...props }: BlockquoteProps) {
  return (
    <blockquote
      className={cn(
        "rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/70 px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--hp-text-secondary)]",
        className
      )}
      {...props}
    >
      <div>{children}</div>
      {author ? (
        <footer className="mt-1.5 text-xs text-[var(--hp-text-muted)]">— {author}</footer>
      ) : null}
    </blockquote>
  );
}
