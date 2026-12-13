import type { Metadata } from "next";
import Link from "next/link";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { getTabBySlug, listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ tab?: string | string[] }>;
}

function normalizeTabParam(raw?: string | string[]): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const params = await searchParams;
  const tabSlug = normalizeTabParam(params.tab);
  const env = getEnv();
  const canonicalUrl = tabSlug
    ? new URL(`/?tab=${encodeURIComponent(tabSlug)}`, env.APP_URL).toString()
    : new URL("/", env.APP_URL).toString();

  if (!tabSlug) {
    return {
      title: `${zhCN.site.name} — ${zhCN.site.tagline}`,
      description: zhCN.site.tagline,
      alternates: { canonical: canonicalUrl },
    };
  }

  const activeTab = await getTabBySlug(getDb(), tabSlug);
  const title = activeTab
    ? `${activeTab.name} — ${zhCN.site.name}`
    : `${zhCN.site.name} — ${zhCN.site.tagline}`;
  const description = activeTab?.description || zhCN.site.tagline;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
  };
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const requestedTabSlug = normalizeTabParam(params.tab);
  const db = getDb();

  const [tabs, activeTab, viewer] = await Promise.all([
    listActiveTabs(db),
    requestedTabSlug ? getTabBySlug(db, requestedTabSlug) : Promise.resolve(null),
    getVerifiedPublicViewer(),
  ]);

  const effectiveTabSlug = activeTab?.slug;
  const nodes = await listActiveNodes(db, { tabSlug: effectiveTabSlug });

  return (
    <SiteShell tabs={tabs} nodes={nodes} activeTabSlug={effectiveTabSlug} viewer={viewer}>
      <section className="rounded border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2.5 dark:border-neutral-800">
          <div>
            <h1 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {activeTab ? activeTab.name : zhCN.taxonomy.topicListPlaceholderTitle}
            </h1>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              {activeTab?.description || zhCN.taxonomy.topicListPlaceholderDesc}
            </p>
          </div>
          {activeTab ? (
            <Link
              href="/"
              className="rounded border border-neutral-200 px-2 py-0.5 text-xs text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              {zhCN.taxonomy.backHome}
            </Link>
          ) : null}
        </header>

        {/* 紧凑节点子栏 */}
        <div className="border-b border-neutral-100 bg-neutral-50/70 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900/60">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {zhCN.taxonomy.allNodesInTab}:
            </span>
            {nodes.length === 0 ? (
              <span className="text-xs text-neutral-400 dark:text-neutral-500">
                {zhCN.taxonomy.emptyTabs}
              </span>
            ) : (
              nodes.map((node) => (
                <Link
                  key={node.slug}
                  href={`/n/${encodeURIComponent(node.slug)}`}
                  className="inline-flex items-center gap-1 rounded border border-neutral-200 bg-white px-2 py-0.5 text-xs text-neutral-700 transition hover:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                >
                  <span>{node.name}</span>
                  {node.isTradeEnabled ? (
                    <span className="rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                      {zhCN.taxonomy.tradeEnabledBadge}
                    </span>
                  ) : null}
                </Link>
              ))
            )}
          </div>
        </div>

        {/* 紧凑高密度 Topic 列表占位容器（j/k 快捷键定位目标） */}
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
