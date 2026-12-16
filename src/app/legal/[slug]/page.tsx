import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { LegalAcceptButton } from "@/components/legal/LegalAcceptButton";
import { Alert, buttonVariants, Card, CardContent, CardHeader, CardTitle, InlineCode } from "@/components/ui";
import { cn } from "@/design-system";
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
      <Card>
        <article>
          <CardHeader className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <CardTitle as="h1" className="text-base">
                {doc.activeVersion?.title ?? doc.defaultTitleZhCn}
              </CardTitle>
              <Link href="/legal" className={cn(buttonVariants({ variant: "ghost", size: "xs" }))}>
                返回目录
              </Link>
            </div>
            {doc.activeVersion ? (
              <p className="text-xs text-[var(--hp-text-muted)]">
                版本 {doc.activeVersion.version} · 语言 {doc.activeVersion.effectiveLocale} · SHA-256{" "}
                <InlineCode>{doc.activeVersion.contentSha256.slice(0, 12)}...</InlineCode>
              </p>
            ) : null}
          </CardHeader>

          <CardContent className="space-y-4">
            {doc.activeVersion ? (
              <>
                {doc.activeVersion.summary ? (
                  <Alert variant="neutral" title="修订摘要" className="text-xs">
                    {doc.activeVersion.summary}
                  </Alert>
                ) : null}
                <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-[var(--hp-text-secondary)]">
                  {doc.activeVersion.bodyMarkdown}
                </pre>

                {access.state === "verified" ? (
                  <div className="border-t border-[var(--hp-divider)] pt-4">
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
              <p className="text-xs text-[var(--hp-text-muted)]">暂无已生效版本。</p>
            )}
          </CardContent>
        </article>
      </Card>
    </SiteShell>
  );
}
