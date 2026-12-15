import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { TopicListRows, TopicSortBar } from "@/components/discussion/TopicListRows";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  listTopics,
  TRADE_KINDS,
  TRADE_STATUSES,
  type TopicSortMode,
  type TradeKind,
  type TradeStatus,
} from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { getNodeBySlug, listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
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

  const [tabNodes, topicFeed] = await Promise.all([
    listActiveNodes(db, { tabSlug: node.tabSlug }),
    listTopics(db, {
      sort,
      nodeSlug: node.slug,
      tradeKind: node.isTradeEnabled ? tradeKind : undefined,
      tradeStatus: node.isTradeEnabled ? tradeStatus : undefined,
      excludeTopicIds,
    }),
  ]);

  const filterParams = new URLSearchParams();
  if (node.isTradeEnabled && tradeKind) filterParams.set("tradeKind", tradeKind);
  if (node.isTradeEnabled && tradeStatus) filterParams.set("tradeStatus", tradeStatus);
  const filterQuery = filterParams.toString();
  const baseHref = filterQuery
    ? `/n/${encodeURIComponent(node.slug)}?${filterQuery}`
    : `/n/${encodeURIComponent(node.slug)}`;

  return (
    <SiteShell
      tabs={tabs}
      nodes={tabNodes}
      activeTabSlug={node.tabSlug}
      activeNodeSlug={node.slug}
      viewer={viewer}
    >
      <section className="rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)]">
        <header className="border-b border-[var(--hp-border-soft)] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link
                href={`/?tab=${encodeURIComponent(node.tabSlug)}`}
                className="text-xs text-[var(--hp-text-muted)] transition-colors hover:text-[var(--hp-text)]"
              >
                {node.tabName}
              </Link>
              <span className="text-xs text-[var(--hp-text-subtle)]">/</span>
              <h1 className="text-base font-semibold text-[var(--hp-text)]">
                {node.name}
              </h1>
              {node.isTradeEnabled ? (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  {zhCN.taxonomy.tradeEnabledBadge}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <TopicSortBar baseHref={baseHref} activeSort={sort} />
              <Link
                href="/"
                className="hp-btn hp-btn-secondary hp-btn-sm"
              >
                {zhCN.taxonomy.backHome}
              </Link>
            </div>
          </div>
          {node.description ? (
            <p className="mt-1.5 text-xs text-[var(--hp-text-muted)]">
              {node.description}
            </p>
          ) : null}
          {node.isTradeEnabled ? (
            <form
              action={`/n/${encodeURIComponent(node.slug)}`}
              method="GET"
              className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--hp-border-soft)] pt-2.5 text-xs"
            >
              {sort !== "active" ? <input type="hidden" name="sort" value={sort} /> : null}
              <select
                name="tradeKind"
                defaultValue={tradeKind ?? ""}
                aria-label="交易类型筛选"
                className="hp-input h-8 px-2.5 text-xs"
              >
                <option value="">全部交易类型</option>
                <option value="sell">出售</option>
                <option value="buy">求购</option>
                <option value="service">服务</option>
                <option value="deal">优惠情报</option>
              </select>
              <select
                name="tradeStatus"
                defaultValue={tradeStatus ?? ""}
                aria-label="交易状态筛选"
                className="hp-input h-8 px-2.5 text-xs"
              >
                <option value="">全部状态</option>
                <option value="Active">进行中</option>
                <option value="Completed">已成交</option>
                <option value="Closed">已关闭</option>
                <option value="Expired">已过期</option>
                <option value="Disputed">争议冻结</option>
              </select>
              <button
                type="submit"
                className="hp-btn hp-btn-primary hp-btn-sm"
              >
                筛选
              </button>
            </form>
          ) : null}
        </header>

        <TopicListRows items={topicFeed.items} showNodeBadge={false} />
      </section>
    </SiteShell>
  );
}
