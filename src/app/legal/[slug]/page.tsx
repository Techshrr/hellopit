import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { DocsShell } from "@/components/layout/DocsShell";
import { LegalDocumentReader, type LegalTocItem } from "@/components/legal/LegalDocumentReader";
import { renderSafeMarkdown } from "@/modules/discussion";
import { getPublicLegalDocumentBySlug, LegalError, listPublicLegalDocuments } from "@/modules/legal";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

function extractH2Toc(markdown: string): LegalTocItem[] {
  const lines = markdown.split(/\r?\n/);
  const items: LegalTocItem[] = [];
  for (const line of lines) {
    const match = /^##\s+(.+)$/.exec(line.trim());
    if (match?.[1]) {
      items.push({
        id: `sec-${items.length + 1}`,
        text: match[1].trim(),
      });
    }
  }
  return items;
}

/**
 * 若正文紧跟 `# 标题` 后包含重复的头部元数据（如 **版本号**、**适用平台**、**运营主体**、**最后修订**），
 * 在进入正文章节前予以剥离，避免与页面标题栏信息重复堆叠。
 */
function stripRedundantMarkdownLead(markdown: string): string {
  const firstSectionIdx = markdown.search(/\r?\n##\s+/);
  if (firstSectionIdx <= 0) return markdown;
  const lead = markdown.slice(0, firstSectionIdx);
  const rest = markdown.slice(firstSectionIdx).replace(/^\r?\n+/, "");
  const cleanedLeadLines = lead
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      if (/^#\s+/.test(t)) return false;
      if (/^\*\*(版本号|适用平台|适用范围|适用对象|运营主体|数据控制者|隐私联系邮箱|知识产权受理邮箱|最后修订|重要提醒)\*\*[：:]/.test(t)) {
        return false;
      }
      return true;
    });
  const keptLead = cleanedLeadLines.join("\n").trim();
  return keptLead ? `${keptLead}\n\n${rest}` : rest;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const db = getDb();
  try {
    const doc = await getPublicLegalDocumentBySlug(db, decodeURIComponent(slug), {
      locale: "zh-CN",
    });
    const title = doc.activeVersion?.title ?? doc.defaultTitleZhCn;
    return {
      title: `${title} — ${zhCN.site.name} 法律中心`,
      description: doc.activeVersion?.summary || undefined,
    };
  } catch {
    return {
      title: `法律文档详情 — ${zhCN.site.name}`,
    };
  }
}

export default async function LegalDocumentDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const db = getDb();
  const [access, locale] = await Promise.all([getServerViewerAccess(), getServerLocale()]);

  const accountId = access.state === "verified" ? access.auth.accountId : null;
  let doc;
  try {
    doc = await getPublicLegalDocumentBySlug(db, decodedSlug, {
      locale,
      accountId,
    });
  } catch (err) {
    if (err instanceof LegalError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  const allDocs = await listPublicLegalDocuments(db, { locale, accountId });
  const rawMarkdown = doc.activeVersion?.bodyMarkdown ?? "";
  const cleanedMarkdown = rawMarkdown ? stripRedundantMarkdownLead(rawMarkdown) : "";
  const tocItems = extractH2Toc(cleanedMarkdown);
  const renderedHtml = cleanedMarkdown ? renderSafeMarkdown(cleanedMarkdown).html : "";

  return (
    <DocsShell viewer={access.state === "verified" ? access.auth.user : null} section="legal">
      <LegalDocumentReader
        currentDoc={doc}
        allDocs={allDocs}
        renderedHtml={renderedHtml}
        tocItems={tocItems}
        viewerAuthenticated={access.state === "verified"}
      />
    </DocsShell>
  );
}
