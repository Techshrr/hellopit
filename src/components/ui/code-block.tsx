"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/design-system";
import { formatCodeLanguageLabel, highlightCodeToSafeHtml } from "@/shared/markdown/highlight";

export function InlineCode({ className, children, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <code
      className={cn(
        "rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-1.5 py-0.5 font-mono text-[0.875em] text-[var(--hp-text-primary)]",
        className
      )}
      {...props}
    >
      {children}
    </code>
  );
}

export interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  className?: string;
}

/**
 * 独立代码块组件：内置 highlight.js 词法高亮、语言标签与一键复制按钮。
 */
export function CodeBlock({ code, language = "", filename, className }: CodeBlockProps) {
  const [copied, setCopied] = React.useState(false);
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const highlightedHtml = React.useMemo(
    () => highlightCodeToSafeHtml(code, language),
    [code, language]
  );

  const label = filename || formatCodeLanguageLabel(language);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className={cn("hp-code-block", className)}>
      <div className="hp-code-toolbar">
        <span className="hp-code-lang">{label}</span>
        <button type="button" onClick={() => void handleCopy()} className="hp-code-copy inline-flex items-center gap-1">
          {copied ? (
            <>
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>已复制</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>复制代码</span>
            </>
          )}
        </button>
      </div>
      <pre className="hp-code">
        <code
          className={language ? `language-${language} hljs` : "hljs"}
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      </pre>
    </div>
  );
}
