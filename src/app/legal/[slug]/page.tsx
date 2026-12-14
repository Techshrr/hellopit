import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { LegalAcceptButton } from "@/components/legal/LegalAcceptButton";
import { getPublicLegalDocumentBySlug, LegalError } from "@/modules/legal";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `法律文档详情 — ${zhCN.site.name}`,
};

export default async function LegalDocumentDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const db = getDb();
  const [tabs, nodes, access, locale] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
    getServerLocale(),
  ]);

  let doc;
  try {
    doc = await getPublicLegalDocumentBySlug(db, decodeURIComponent(slug), {
      locale,
      accountId: access.state === "verified" ? access.auth.accountId : null,
    });
  } catch (err) {
    if (err instanceof LegalError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
    >
      <article className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="space-y-1 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {doc.activeVersion?.title ?? doc.defaultTitleZhCn}
            </h1>
            <Link
              href="/legal"
              className="text-xs text-neutral-500 underline hover:text-neutral-900 dark:text-neutral-400"
            >
              返回目录
            </Link>
          </div>
          {doc.activeVersion ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              版本 {doc.activeVersion.version} · 语言 {doc.activeVersion.effectiveLocale} · SHA-256{" "}
              <code className="font-mono">{doc.activeVersion.contentSha256.slice(0, 12)}...</code>
            </p>
          ) : null}
        </header>

        {doc.activeVersion ? (
          <>
            {doc.activeVersion.summary ? (
              <div className="rounded border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-800/40 dark:text-neutral-300">
                <strong>修订摘要：</strong>
                {doc.activeVersion.summary}
              </div>
            ) : null}
            <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-neutral-800 dark:text-neutral-200">
              {doc.activeVersion.bodyMarkdown}
            </pre>

            {access.state === "verified" ? (
              <div className="border-t border-neutral-100 pt-4 dark:border-neutral-800">
                <LegalAcceptButton
                  slug={doc.slug}
                  version={doc.activeVersion.version}
                  locale={doc.activeVersion.effectiveLocale}
                  initialAccepted={Boolean(doc.acceptedByViewer)}
                />
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-xs text-neutral-500">暂无已生效版本。</p>
        )}
      </article>
    </SiteShell>
  );
}
