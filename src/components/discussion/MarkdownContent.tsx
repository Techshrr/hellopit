"use client";

import { MarkdownRenderer, type MarkdownRendererProps } from "@/components/ui";

export type MarkdownContentProps = MarkdownRendererProps;

/**
 * 讨论域 Markdown 渲染入口，直接复用 Design System 2.0 `MarkdownRenderer`。
 */
export function MarkdownContent(props: MarkdownContentProps) {
  return <MarkdownRenderer {...props} />;
}
