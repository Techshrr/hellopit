import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { LegalDocumentReader, type LegalTocItem } from "@/components/legal/LegalDocumentReader";
import { renderSafeMarkdown } from "@/modules/discussion";
import { getPublicLegalDocumentBySlug, LegalError, listPublicLegalDocuments } from "@/modules/legal";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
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
  const [tabs, nodes, access, locale] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
    getServerLocale(),
  ]);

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
  const tocItems = extractH2Toc(rawMarkdown);
  const renderedHtml = rawMarkdown ? renderSafeMarkdown(rawMarkdown).html : "";

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
      hideSidebar
    >
      <LegalDocumentReader
        currentDoc={doc}
        allDocs={allDocs}
        renderedHtml={renderedHtml}
        tocItems={tocItems}
        viewerAuthenticated={access.state === "verified"}
      />
    </SiteShell>
  );
}
