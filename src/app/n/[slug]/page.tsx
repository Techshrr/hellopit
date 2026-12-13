import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { getNodeBySlug, listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface NodePageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: NodePageProps): Promise<Metadata> {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const node = await getNodeBySlug(getDb(), decodedSlug);
  if (!node) {
    return {
      title: `${zhCN.errors.notFound} — ${zhCN.site.name}`,
    };
  }

  const canonicalUrl = new URL(
    `/n/${encodeURIComponent(node.slug)}`,
    getEnv().APP_URL
  ).toString();

  return {
    title: `${node.name} — ${zhCN.site.name}`,
    description: node.description || `${node.tabName} / ${node.name}`,
    alternates: { canonical: canonicalUrl },
  };
}

export default async function NodePage({ params }: NodePageProps) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const db = getDb();

  const [tabs, node, viewer] = await Promise.all([
    listActiveTabs(db),
    getNodeBySlug(db, decodedSlug),
    getVerifiedPublicViewer(),
  ]);

  if (!node) {
    notFound();
  }

  const tabNodes = await listActiveNodes(db, { tabSlug: node.tabSlug });

  return (
    <SiteShell
      tabs={tabs}
      nodes={tabNodes}
      activeTabSlug={node.tabSlug}
      activeNodeSlug={node.slug}
      viewer={viewer}
    >
      <section className="rounded border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-200 px-3 py-3 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link
                href={`/?tab=${encodeURIComponent(node.tabSlug)}`}
                className="text-xs text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
              >
                {node.tabName}
              </Link>
              <span className="text-xs text-neutral-400">/</span>
              <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {node.name}
              </h1>
              {node.isTradeEnabled ? (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                  {zhCN.taxonomy.tradeEnabledBadge}
                </span>
              ) : null}
            </div>
            <Link
              href="/"
              className="rounded border border-neutral-200 px-2 py-0.5 text-xs text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              {zhCN.taxonomy.backHome}
            </Link>
          </div>
          {node.description ? (
            <p className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
              {node.description}
            </p>
          ) : null}
        </header>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
          <div
            data-topic-row
            tabIndex={-1}
            className="px-3 py-3 text-xs text-neutral-500 outline-none focus:bg-neutral-50 dark:text-neutral-400 dark:focus:bg-neutral-800/50"
          >
            {zhCN.taxonomy.topicListPlaceholderDesc}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
