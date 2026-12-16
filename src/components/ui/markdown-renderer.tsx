"use client";

import * as React from "react";
import { cn } from "@/design-system";
import { formatCodeLanguageLabel } from "@/shared/markdown/highlight";

export interface MarkdownRendererProps {
  html: string;
  className?: string;
}

/**
 * 渲染经过服务端 XSS 净化的 Markdown HTML，并为 `<pre class="hp-code">` 自动附加语言标识栏、
 * 一键复制按钮与横向滚动容器（严格保持服务端 `sanitize-html` 白名单契约）。
 */
export function MarkdownRenderer({ html, className }: MarkdownRendererProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const preElements = Array.from(root.querySelectorAll("pre.hp-code"));
    const cleanups: Array<() => void> = [];

    for (const pre of preElements) {
      if (pre.parentElement?.classList.contains("hp-code-block")) {
        continue;
      }

      const codeEl = pre.querySelector("code");
      const langClass = codeEl?.className ?? "";
      const langMatch = /language-([a-z0-9_-]+)/i.exec(langClass);
      const langLabel = formatCodeLanguageLabel(langMatch?.[1] ?? "");

      const wrapper = document.createElement("div");
      wrapper.className = "hp-code-block";

      const toolbar = document.createElement("div");
      toolbar.className = "hp-code-toolbar";

      const langSpan = document.createElement("span");
      langSpan.className = "hp-code-lang";
      langSpan.textContent = langLabel;

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "hp-code-copy";
      copyBtn.textContent = "复制代码";

      let resetTimer: number | null = null;
      const onCopy = async () => {
        const rawText = codeEl?.textContent ?? pre.textContent ?? "";
        try {
          await navigator.clipboard.writeText(rawText);
          copyBtn.textContent = "已复制";
        } catch {
          copyBtn.textContent = "复制失败";
        }
        if (resetTimer) window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => {
          copyBtn.textContent = "复制代码";
        }, 1600);
      };

      copyBtn.addEventListener("click", onCopy);
      cleanups.push(() => {
        copyBtn.removeEventListener("click", onCopy);
        if (resetTimer) window.clearTimeout(resetTimer);
      });

      toolbar.appendChild(langSpan);
      toolbar.appendChild(copyBtn);

      pre.parentNode?.insertBefore(wrapper, pre);
      wrapper.appendChild(toolbar);
      wrapper.appendChild(pre);
    }

    const imgElements = Array.from(root.querySelectorAll("img"));
    const replaceBrokenImg = (img: HTMLImageElement) => {
      if (img.dataset.hpBrokenHandled === "1") return;
      img.dataset.hpBrokenHandled = "1";
      const box = document.createElement("div");
      box.className =
        "my-2 flex items-center justify-between gap-3 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-3 py-2 text-xs text-[var(--hp-text-muted)]";
      const label = document.createElement("span");
      const altText = img.getAttribute("alt")?.trim();
      label.textContent = altText ? `图片暂不可用：${altText}` : "图片暂不可用或已失效";
      box.appendChild(label);
      const src = img.getAttribute("src");
      if (src && /^https?:\/\//i.test(src)) {
        const link = document.createElement("a");
        link.href = src;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "shrink-0 font-medium text-[var(--hp-accent)] hover:underline";
        link.textContent = "查看原链接";
        box.appendChild(link);
      }
      img.replaceWith(box);
    };

    for (const img of imgElements) {
      if (img.complete && img.naturalWidth === 0) {
        replaceBrokenImg(img);
        continue;
      }
      const onError = () => replaceBrokenImg(img);
      img.addEventListener("error", onError, { once: true });
      cleanups.push(() => img.removeEventListener("error", onError));
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [html]);

  return (
    <div
      ref={containerRef}
      className={cn("hp-markdown", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * 富文本内容容器（如政策条款、辅助说明区块）。
 */
export function RichTextContent({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("hp-markdown", className)} {...props}>
      {children}
    </div>
  );
}
