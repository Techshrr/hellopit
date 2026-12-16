"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { FileText, History, ShieldCheck } from "lucide-react";
import {
  Alert,
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardHeader,
  InlineCode,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { PublishedLegalDocumentView } from "@/modules/legal";
import { formatDateTimeCn, formatLegalScope } from "@/shared/copy/labels";
import { LegalAcceptButton } from "./LegalAcceptButton";

export interface LegalTocItem {
  id: string;
  text: string;
}

export interface LegalDocumentReaderProps {
  currentDoc: PublishedLegalDocumentView;
  allDocs: PublishedLegalDocumentView[];
  renderedHtml: string;
  tocItems: LegalTocItem[];
  viewerAuthenticated: boolean;
}

const POLICY_GROUPS: Array<{ title: string; slugs: string[] }> = [
  {
    title: "基础协议与隐私",
    slugs: ["terms-of-service", "privacy-policy", "acceptable-use-policy"],
  },
  {
    title: "商家与交易规则",
    slugs: ["merchant-terms", "trade-disclaimer"],
  },
  {
    title: "版权、治理与技术说明",
    slugs: ["ip-copyright-policy", "content-reporting-policy", "cookie-policy"],
  },
];

export function LegalDocumentReader({
  currentDoc,
  allDocs,
  renderedHtml,
  tocItems,
  viewerAuthenticated,
}: LegalDocumentReaderProps) {
  const proseRef = useRef<HTMLDivElement | null>(null);
  const docMap = new Map(allDocs.map((d) => [d.slug, d] as const));
  const active = currentDoc.activeVersion;
  const isDraft = active?.version.endsWith("-draft") ?? false;
  const versionHistory = currentDoc.versionHistory ?? [];
  const relatedDocs = allDocs.filter((d) => d.slug !== currentDoc.slug).slice(0, 3);

  useEffect(() => {
    const root = proseRef.current;
    if (!root) return;
    const headings = Array.from(root.querySelectorAll("h2"));
    headings.forEach((h2, index) => {
      const targetId = tocItems[index]?.id ?? `sec-${index + 1}`;
      h2.id = targetId;
      h2.style.scrollMarginTop = "5.5rem";
    });
  }, [renderedHtml, tocItems]);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* 移动端顶部政策切换与目录 */}
      <div className="space-y-3 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <Link href="/legal" className={cn(buttonVariants({ variant: "outline", size: "xs" }))}>
            ← 法律中心首页
          </Link>
          <Link
            href="/legal/privacy-requests"
            className={cn(buttonVariants({ variant: "secondary", size: "xs" }))}
          >
            隐私权利申请
          </Link>
        </div>

        <nav aria-label="法律政策文档目录" className="flex gap-1.5 overflow-x-auto pb-1">
          {allDocs.map((doc) => {
            const selected = doc.slug === currentDoc.slug;
            return (
              <Link
                key={doc.slug}
                href={`/legal/${doc.slug}`}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium no-underline transition-colors",
                  selected
                    ? "border-[var(--hp-accent)]/40 bg-[var(--hp-accent-soft)] text-[var(--hp-accent-fg)]"
                    : "border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-secondary)]"
                )}
              >
                {doc.defaultTitleZhCn}
              </Link>
            );
          })}
        </nav>

        {tocItems.length > 0 ? (
          <details className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-3.5 py-2.5 text-xs">
            <summary className="cursor-pointer font-medium text-[var(--hp-text-primary)]">
              本页章节目录（{tocItems.length} 节）
            </summary>
            <ol className="mt-2 space-y-1.5 border-t border-[var(--hp-divider)] pt-2">
              {tocItems.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="block py-0.5 text-[var(--hp-text-secondary)] hover:text-[var(--hp-accent-fg)] no-underline"
                  >
                    {item.text}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>

      <div className="flex items-start gap-6">
        {/* 桌面端左栏：8 份政策分组目录 */}
        <aside className="hidden w-56 shrink-0 space-y-5 lg:sticky lg:top-20 lg:block">
          <div className="space-y-4 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3.5">
            <Link
              href="/legal"
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] no-underline"
            >
              <ShieldCheck className="h-4 w-4 text-[var(--hp-accent)]" aria-hidden="true" />
              <span>法律与规则中心</span>
            </Link>

            {POLICY_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1">
                <div className="px-2 text-xs font-medium text-[var(--hp-text-muted)]">
                  {group.title}
                </div>
                <ul className="space-y-0.5">
                  {group.slugs.map((slug) => {
                    const item = docMap.get(slug);
                    if (!item) return null;
                    const selected = item.slug === currentDoc.slug;
                    return (
                      <li key={slug}>
                        <Link
                          href={`/legal/${item.slug}`}
                          aria-current={selected ? "page" : undefined}
                          className={cn(
                            "block rounded-[var(--hp-radius-md)] px-2.5 py-1.5 text-xs no-underline transition-colors",
                            selected
                              ? "bg-[var(--hp-accent-soft)] font-semibold text-[var(--hp-accent-fg)]"
                              : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                          )}
                        >
                          {item.defaultTitleZhCn}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            <div className="border-t border-[var(--hp-divider)] pt-3">
              <Link
                href="/legal/privacy-requests"
                className={cn(
                  buttonVariants({ variant: "outline", size: "xs" }),
                  "w-full justify-center"
                )}
              >
                隐私权利与数据导出
              </Link>
            </div>
          </div>
        </aside>

        {/* 中央主阅读区 */}
        <article className="min-w-0 flex-1 space-y-5">
          <Card>
            <CardHeader className="space-y-3 border-b border-[var(--hp-divider)] pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={isDraft ? "warning" : "success"}>
                  {isDraft ? "草案底稿 · 待律师终审" : "现行生效版本"}
                </Badge>
                {active ? (
                  <Badge variant="subtle" className="font-mono">
                    v{active.version}
                  </Badge>
                ) : null}
                {active?.isMajorRevision ? <Badge variant="danger">重大修订</Badge> : null}
                <Badge variant="outline">{formatLegalScope(currentDoc.requiredAtScope)}</Badge>
              </div>

              <h1 className="text-xl font-semibold tracking-tight text-[var(--hp-text-primary)] sm:text-2xl">
                {active?.title ?? currentDoc.defaultTitleZhCn}
              </h1>

              {active ? (
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--hp-text-muted)]">
                  <span>生效日期：{formatDateTimeCn(active.effectiveAt)}</span>
                  <span>发布更新：{formatDateTimeCn(active.publishedAt)}</span>
                  <span>文档语言：{active.effectiveLocale === "zh-CN" ? "简体中文" : active.effectiveLocale}</span>
                </div>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-5 pt-5">
              {active ? (
                <>
                  {isDraft ? (
                    <Alert variant="info" className="text-xs leading-relaxed">
                      本文本为 HelloPit 结合真实系统架构编制的完整中文政策草案。其中标注「待运营主体确认」的公司主体、官方邮箱与法律管辖条款，须在正式商业上线前确认并经适用法域执业律师审定后发布为正式版本。
                    </Alert>
                  ) : null}

                  {active.summary ? (
                    <div className="rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] px-4 py-3 text-sm leading-relaxed text-[var(--hp-text-secondary)]">
                      <span className="font-medium text-[var(--hp-text-primary)]">核心摘要：</span>
                      {active.summary}
                    </div>
                  ) : null}

                  <div
                    ref={proseRef}
                    className={cn(
                      "hp-legal-prose break-words text-[15px] leading-7 text-[var(--hp-text-secondary)]",
                      "[&_h1]:hidden",
                      "[&_h2]:mt-7 [&_h2]:mb-3 [&_h2]:border-b [&_h2]:border-[var(--hp-divider)] [&_h2]:pb-1.5 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-[var(--hp-text-primary)]",
                      "[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-[var(--hp-text-primary)]",
                      "[&_p]:mb-3.5",
                      "[&_strong]:font-semibold [&_strong]:text-[var(--hp-text-primary)]",
                      "[&_ul]:mb-3.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-3.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1.5",
                      "[&_a]:text-[var(--hp-accent-fg)] [&_a]:underline [&_a]:underline-offset-2",
                      "[&_blockquote]:my-4 [&_blockquote]:rounded-r-[var(--hp-radius-md)] [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--hp-accent)] [&_blockquote]:bg-[var(--hp-surface-sunken)] [&_blockquote]:px-4 [&_blockquote]:py-2.5 [&_blockquote]:text-sm",
                      "[&_blockquote_p:last-child]:mb-0",
                      "[&_code]:rounded [&_code]:bg-[var(--hp-surface-sunken)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs [&_code]:text-[var(--hp-text-primary)]",
                      "[&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:text-xs",
                      "[&_th]:border [&_th]:border-[var(--hp-border)] [&_th]:bg-[var(--hp-surface-sunken)] [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-[var(--hp-text-primary)]",
                      "[&_td]:border [&_td]:border-[var(--hp-border)] [&_td]:px-3 [&_td]:py-2"
                    )}
                    dangerouslySetInnerHTML={{ __html: renderedHtml }}
                  />

                  {viewerAuthenticated ? (
                    <div className="border-t border-[var(--hp-divider)] pt-5">
                      <LegalAcceptButton
                        slug={currentDoc.slug}
                        version={active.version}
                        locale={active.effectiveLocale}
                        initialAccepted={Boolean(currentDoc.acceptedByViewer)}
                      />
                    </div>
                  ) : null}

                  <details className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/55 px-4 py-3 text-xs">
                    <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-[var(--hp-text-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <History className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
                        <span>版本历史与内容校验信息（共 {Math.max(1, versionHistory.length)} 个版本）</span>
                      </span>
                      <span className="text-[var(--hp-text-muted)]">展开查看</span>
                    </summary>
                    <div className="mt-3 space-y-2.5 border-t border-[var(--hp-divider)] pt-3">
                      <div className="text-[var(--hp-text-muted)]">
                        当前内容 SHA-256 校验摘要：<InlineCode>{active.contentSha256}</InlineCode>
                      </div>
                      {versionHistory.length > 0 ? (
                        <ul className="space-y-2">
                          {versionHistory.map((item) => (
                            <li
                              key={item.publicId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface)] px-3 py-2"
                            >
                              <div className="space-y-0.5">
                                <div className="font-medium text-[var(--hp-text-primary)]">
                                  v{item.version}{" "}
                                  {item.isMajorRevision ? "· 重大修订" : ""}
                                </div>
                                <div className="text-[var(--hp-text-muted)]">{item.summary}</div>
                              </div>
                              <div className="text-[var(--hp-text-muted)] tabular-nums">
                                生效：{formatDateTimeCn(item.effectiveAt)}
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </details>
                </>
              ) : (
                <p className="text-sm text-[var(--hp-text-muted)]">该政策暂未发布已生效版本。</p>
              )}
            </CardContent>
          </Card>

          {/* 相关政策推荐 */}
          {relatedDocs.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--hp-text-primary)]">
                  <FileText className="h-4 w-4 text-[var(--hp-accent)]" aria-hidden="true" />
                  <span>相关政策与规则</span>
                </div>
              </CardHeader>
              <CardContent className="grid gap-2.5 sm:grid-cols-3">
                {relatedDocs.map((rel) => (
                  <Link
                    key={rel.slug}
                    href={`/legal/${rel.slug}`}
                    className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/60 p-3 no-underline transition-colors hover:border-[var(--hp-accent)]/45 hover:bg-[var(--hp-surface-hover)]"
                  >
                    <div className="text-xs font-semibold text-[var(--hp-text-primary)]">
                      {rel.defaultTitleZhCn}
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs text-[var(--hp-text-muted)]">
                      {rel.activeVersion?.summary ?? formatLegalScope(rel.requiredAtScope)}
                    </div>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </article>

        {/* 桌面端右栏：本页章节目录 */}
        {tocItems.length > 0 ? (
          <aside className="hidden w-48 shrink-0 xl:sticky xl:top-20 xl:block">
            <div className="rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3.5 text-xs">
              <div className="mb-2.5 font-semibold text-[var(--hp-text-primary)]">本页目录</div>
              <ol className="space-y-1.5 border-l border-[var(--hp-divider)] pl-3">
                {tocItems.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="block leading-snug text-[var(--hp-text-muted)] hover:text-[var(--hp-accent-fg)] no-underline"
                    >
                      {item.text}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
