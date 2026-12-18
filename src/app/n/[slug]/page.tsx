import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { TopicListLiveClient } from "@/components/discussion/TopicListLiveClient";
import { TopicSortBar } from "@/components/discussion/TopicListRows";
import { CommunityShell } from "@/components/layout/CommunityShell";
import { SkeletonTopicList } from "@/components/skeleton";
import { Badge, Breadcrumb, Button, buttonVariants, Card, NativeSelect } from "@/components/ui";
import { cn } from "@/design-system";
import {
  listPinnedTopics,
  listTopics,
  TRADE_KINDS,
  TRADE_STATUSES,
  type TopicSortMode,
  type TradeKind,
  type TradeStatus,
} from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { getNodeBySlug, listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { formatSeoPageTitle, safeGetPublicSiteSettings } from "@/shared/branding";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface NodePageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    sort?: string | string[];
    tradeKind?: string | string[];
    tradeStatus?: string | string[];
  }>;
}

function firstString(raw?: string | string[]): string | undefined {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = val?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeSort(raw?: string | string[]): TopicSortMode {
  const trimmed = firstString(raw);
  if (trimmed === "latest" || trimmed === "hot") return trimmed;
  return "active";
}

export async function generateMetadata({ params }: NodePageProps): Promise<Metadata> {
  const [{ slug }, settings] = await Promise.all([params, safeGetPublicSiteSettings()]);
  const decodedSlug = decodeURIComponent(slug);
  const node = await getNodeBySlug(getDb(), decodedSlug);
  if (!node) {
    return {
      title: formatSeoPageTitle(zhCN.errors.notFound, settings),
    };
  }

  const canonicalUrl = new URL(
    `/n/${encodeURIComponent(node.slug)}`,
    getEnv().APP_URL
  ).toString();

  return {
    title: formatSeoPageTitle(node.name, settings),
    description: node.description || `${node.tabName} / ${node.name} · ${settings.tagline}`,
    alternates: { canonical: canonicalUrl },
  };
}

export default async function NodePage({ params, searchParams }: NodePageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const decodedSlug = decodeURIComponent(slug);
  const sort = normalizeSort(query.sort);
  const rawKind = firstString(query.tradeKind);
  const tradeKind = TRADE_KINDS.includes(rawKind as TradeKind)
    ? (rawKind as TradeKind)
    : undefined;
  const rawStatus = firstString(query.tradeStatus);
  const tradeStatus = TRADE_STATUSES.includes(rawStatus as TradeStatus)
    ? (rawStatus as TradeStatus)
    : undefined;
  const db = getDb();

  const [tabs, node, access] = await Promise.all([
    listActiveTabs(db),
    getNodeBySlug(db, decodedSlug),
    getServerViewerAccess(),
  ]);

  if (!node) {
    notFound();
  }

  const viewer = access.state === "verified" ? access.auth.user : null;
  const excludeTopicIds =
    access.state === "verified"
      ? await listIgnoredTopicIds(db, access.auth.accountId)
      : undefined;

  const allNodes = await listActiveNodes(db);

  const filterParams = new URLSearchParams();
  if (node.isTradeEnabled && tradeKind) filterParams.set("tradeKind", tradeKind);
  if (node.isTradeEnabled && tradeStatus) filterParams.set("tradeStatus", tradeStatus);
  const filterQuery = filterParams.toString();
  const baseHref = filterQuery
    ? `/n/${encodeURIComponent(node.slug)}?${filterQuery}`
    : `/n/${encodeURIComponent(node.slug)}`;

  return (
    <CommunityShell
      tabs={tabs}
      nodes={allNodes}
      activeTabSlug={node.tabSlug}
      activeNodeSlug={node.slug}
      viewer={viewer}
    >
      <Card>
        <header className="border-b border-[var(--hp-divider)] px-4 py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Breadcrumb
                items={[
                  { label: "首页", href: "/" },
                  { label: node.tabName, href: `/?tab=${encodeURIComponent(node.tabSlug)}` },
                  { label: node.name },
                ]}
              />
              {node.isTradeEnabled ? (
                <Badge variant="trade">{zhCN.taxonomy.tradeEnabledBadge}</Badge>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <TopicSortBar baseHref={baseHref} activeSort={sort} />
              <Link href="/" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                {zhCN.taxonomy.backHome}
              </Link>
            </div>
          </div>
          <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">{node.name}</h1>
          {node.description ? (
            <p className="text-xs text-[var(--hp-text-muted)]">{node.description}</p>
          ) : null}
          {node.isTradeEnabled ? (
            <form
              action={`/n/${encodeURIComponent(node.slug)}`}
              method="GET"
              className="flex flex-wrap items-center gap-2 border-t border-[var(--hp-divider)] pt-2.5 text-xs"
            >
              {sort !== "active" ? <input type="hidden" name="sort" value={sort} /> : null}
              <NativeSelect
                selectSize="sm"
                name="tradeKind"
                defaultValue={tradeKind ?? ""}
                aria-label="交易类型筛选"
                className="w-auto"
              >
                <option value="">全部交易类型</option>
                <option value="sell">出售</option>
                <option value="buy">求购</option>
                <option value="service">服务</option>
                <option value="deal">优惠情报</option>
              </NativeSelect>
              <NativeSelect
                selectSize="sm"
                name="tradeStatus"
                defaultValue={tradeStatus ?? ""}
                aria-label="交易状态筛选"
                className="w-auto"
              >
                <option value="">全部状态</option>
                <option value="Active">进行中</option>
                <option value="Completed">已成交</option>
                <option value="Closed">已关闭</option>
                <option value="Expired">已过期</option>
                <option value="Disputed">争议冻结</option>
              </NativeSelect>
              <Button type="submit" size="sm">
                筛选
              </Button>
            </form>
          ) : null}
        </header>

        <Suspense fallback={<SkeletonTopicList count={6} className="border-0 rounded-none" />}>
          <NodeTopicFeedSection
            nodeSlug={node.slug}
            tabSlug={node.tabSlug}
            isTradeEnabled={node.isTradeEnabled}
            sort={sort}
            tradeKind={node.isTradeEnabled ? tradeKind : undefined}
            tradeStatus={node.isTradeEnabled ? tradeStatus : undefined}
            excludeTopicIds={excludeTopicIds}
          />
        </Suspense>
      </Card>
    </CommunityShell>
  );
}

async function NodeTopicFeedSection({
  nodeSlug,
  tabSlug,
  isTradeEnabled,
  sort,
  tradeKind,
  tradeStatus,
  excludeTopicIds,
}: {
  nodeSlug: string;
  tabSlug: string;
  isTradeEnabled: boolean;
  sort: TopicSortMode;
  tradeKind?: TradeKind;
  tradeStatus?: TradeStatus;
  excludeTopicIds?: number[];
}) {
  const db = getDb();
  const [pinnedTopics, topicFeed] = await Promise.all([
    listPinnedTopics(db, { nodeSlug, excludeTopicIds }),
    listTopics(db, {
      sort,
      nodeSlug,
      tradeKind: isTradeEnabled ? tradeKind : undefined,
      tradeStatus: isTradeEnabled ? tradeStatus : undefined,
      excludeTopicIds,
      excludePinned: true,
    }),
  ]);

  return (
    <TopicListLiveClient
      key={`${nodeSlug}:${sort}:${tradeKind ?? ""}:${tradeStatus ?? ""}`}
      initialPinnedTopics={pinnedTopics}
      initialTopics={topicFeed.items}
      tabSlug={tabSlug}
      nodeSlug={nodeSlug}
      sort={sort}
      tradeKind={isTradeEnabled ? tradeKind : undefined}
      tradeStatus={isTradeEnabled ? tradeStatus : undefined}
      showNodeBadge={false}
    />
  );
}
