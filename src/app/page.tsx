import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { TopicListLiveClient } from "@/components/discussion/TopicListLiveClient";
import { TopicSortBar } from "@/components/discussion/TopicListRows";
import { CommunityShell } from "@/components/layout/CommunityShell";
import { SkeletonTopicList } from "@/components/skeleton";
import { Badge, buttonVariants, Card } from "@/components/ui";
import { cn } from "@/design-system";
import { listPinnedTopics, listTopics, type TopicSortMode } from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { getTabBySlug, listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { formatSeoPageTitle, safeGetPublicSiteSettings } from "@/shared/branding";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ tab?: string | string[]; sort?: string | string[] }>;
}

function normalizeParam(raw?: string | string[]): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeSort(raw?: string | string[]): TopicSortMode {
  const val = normalizeParam(raw);
  if (val === "latest" || val === "hot") return val;
  return "active";
}

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const [params, settings] = await Promise.all([
    searchParams,
    safeGetPublicSiteSettings(),
  ]);
  const tabSlug = normalizeParam(params.tab);
  const env = getEnv();
  const canonicalUrl = tabSlug
    ? new URL(`/?tab=${encodeURIComponent(tabSlug)}`, env.APP_URL).toString()
    : new URL("/", env.APP_URL).toString();

  if (!tabSlug) {
    return {
      title: `${settings.siteName} — ${settings.tagline}`,
      description: settings.seoDescription || settings.description || settings.tagline,
      ...(settings.seoKeywords ? { keywords: settings.seoKeywords } : {}),
      alternates: { canonical: canonicalUrl },
    };
  }

  const activeTab = await getTabBySlug(getDb(), tabSlug);
  const title = activeTab
    ? formatSeoPageTitle(activeTab.name, settings)
    : `${settings.siteName} — ${settings.tagline}`;
  const description = activeTab?.description || settings.seoDescription || settings.tagline;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
  };
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const requestedTabSlug = normalizeParam(params.tab);
  const sort = normalizeSort(params.sort);
  const db = getDb();

  const [tabs, activeTab, access] = await Promise.all([
    listActiveTabs(db),
    requestedTabSlug ? getTabBySlug(db, requestedTabSlug) : Promise.resolve(null),
    getServerViewerAccess(),
  ]);
  const viewer = access.state === "verified" ? access.auth.user : null;
  const excludeTopicIds =
    access.state === "verified"
      ? await listIgnoredTopicIds(db, access.auth.accountId)
      : undefined;

  const effectiveTabSlug = activeTab?.slug;
  const [allNodes, tabNodes] = await Promise.all([
    listActiveNodes(db),
    effectiveTabSlug ? listActiveNodes(db, { tabSlug: effectiveTabSlug }) : Promise.resolve([]),
  ]);

  const baseHref = effectiveTabSlug
    ? `/?tab=${encodeURIComponent(effectiveTabSlug)}`
    : "/";

  return (
    <CommunityShell tabs={tabs} nodes={allNodes} activeTabSlug={effectiveTabSlug} viewer={viewer}>
      <Card>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hp-divider)] px-4 py-4">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--hp-text-primary)] sm:text-xl">
              {activeTab ? activeTab.name : zhCN.taxonomy.topicListPlaceholderTitle}
            </h1>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--hp-text-muted)]">
              {activeTab?.description || zhCN.taxonomy.topicListPlaceholderDesc}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <TopicSortBar baseHref={baseHref} activeSort={sort} />
            {activeTab ? (
              <Link href="/" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                {zhCN.taxonomy.backHome}
              </Link>
            ) : null}
          </div>
        </header>

        {/* 仅当选中特定一级分类时展示该分类下所属版块，首页全局视图保持极简不与左侧栏重复 */}
        {activeTab && tabNodes.length > 0 ? (
          <div className="border-b border-[var(--hp-divider)] bg-[var(--hp-surface-sunken)]/50 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--hp-text-muted)]">
                下属版块：
              </span>
              {tabNodes.map((node) => (
                <Link
                  key={node.slug}
                  href={`/n/${encodeURIComponent(node.slug)}`}
                  className="inline-flex items-center gap-1.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1 text-xs text-[var(--hp-text-primary)] transition-colors hover:border-[var(--hp-accent)] hover:text-[var(--hp-accent-fg)] no-underline"
                >
                  <span>{node.name}</span>
                  {node.isTradeEnabled ? (
                    <Badge variant="trade">{zhCN.taxonomy.tradeEnabledBadge}</Badge>
                  ) : null}
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        <Suspense fallback={<SkeletonTopicList count={6} className="border-0 rounded-none" />}>
          <HomeTopicFeedSection
            tabSlug={effectiveTabSlug}
            sort={sort}
            excludeTopicIds={excludeTopicIds}
          />
        </Suspense>
      </Card>
    </CommunityShell>
  );
}

async function HomeTopicFeedSection({
  tabSlug,
  sort,
  excludeTopicIds,
}: {
  tabSlug?: string;
  sort: TopicSortMode;
  excludeTopicIds?: number[];
}) {
  const db = getDb();
  const [pinnedTopics, topicFeed] = await Promise.all([
    listPinnedTopics(db, { tabSlug, excludeTopicIds }),
    listTopics(db, { sort, tabSlug, excludeTopicIds, excludePinned: true }),
  ]);

  return (
    <TopicListLiveClient
      key={`${tabSlug ?? "all"}:${sort}`}
      initialPinnedTopics={pinnedTopics}
      initialTopics={topicFeed.items}
      tabSlug={tabSlug}
      sort={sort}
    />
  );
}
