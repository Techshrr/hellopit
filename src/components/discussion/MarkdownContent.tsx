"use client";

import { useEffect, useRef } from "react";
import { formatCodeLanguageLabel } from "@/shared/markdown/highlight";

export interface MarkdownContentProps {
  html: string;
  className?: string;
}

/**
 * 渲染经过服务端 XSS 净化的 Markdown HTML，并为 `<pre class="hp-code">` 自动附加语言标识栏、
 * 一键复制按钮与横向滚动容器（不绕过既有的 `sanitize-html` 白名单契约）。
 */
export function MarkdownContent({ html, className = "" }: MarkdownContentProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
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

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [html]);

  return (
    <div
      ref={containerRef}
      className={`hp-markdown ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
