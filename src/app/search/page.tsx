import type { Metadata } from "next";
import Link from "next/link";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { getSearchDeps, searchPublicContent } from "@/modules/search";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `站内搜索 — ${zhCN.site.name}`,
  description: `在 ${zhCN.site.name} 中搜索公开主题与回复内容`,
};

interface SearchPageProps {
  searchParams: Promise<{
    q?: string | string[];
    node?: string | string[];
    author?: string | string[];
    tradeKind?: string | string[];
    tradeStatus?: string | string[];
    page?: string | string[];
  }>;
}

function firstParam(raw?: string | string[]): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value?.trim() ?? "";
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const q = firstParam(params.q);
  const nodeSlug = firstParam(params.node);
  const author = firstParam(params.author);
  const tradeKind = firstParam(params.tradeKind);
  const tradeStatus = firstParam(params.tradeStatus);
  const rawPage = Number(firstParam(params.page));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const db = getDb();
  const [tabs, nodes, viewer, searchResult] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getVerifiedPublicViewer(),
    searchPublicContent(getSearchDeps(), {
      q,
      nodeSlug: nodeSlug || undefined,
      author: author || undefined,
      topicType: tradeKind || tradeStatus ? "trade" : undefined,
      tradeKind: tradeKind || undefined,
      tradeStatus: tradeStatus || undefined,
      page,
      pageSize: 20,
    }),
  ]);

  const buildPageHref = (nextPage: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (nodeSlug) sp.set("node", nodeSlug);
    if (author) sp.set("author", author);
    if (tradeKind) sp.set("tradeKind", tradeKind);
    if (tradeStatus) sp.set("tradeStatus", tradeStatus);
    if (nextPage > 1) sp.set("page", String(nextPage));
    const qs = sp.toString();
    return qs ? `/search?${qs}` : "/search";
  };

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            站内搜索
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            检索公开 Topic 与 Reply 内容（自动排除已撤回、隐藏或受限信息）。
          </p>
        </header>

        <form action="/search" method="GET" className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="关键词…"
            aria-label="搜索关键词"
            className="h-8 rounded border border-neutral-300 bg-neutral-50 px-2.5 text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none sm:col-span-2 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
          <select
            name="node"
            defaultValue={nodeSlug}
            aria-label="按节点筛选"
            className="h-8 rounded border border-neutral-300 bg-neutral-50 px-2 text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          >
            <option value="">全部 Node</option>
            {nodes.map((node) => (
              <option key={node.slug} value={node.slug}>
                {node.name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="text"
              name="author"
              defaultValue={author}
              placeholder="作者用户名"
              aria-label="按作者筛选"
              className="h-8 min-w-0 flex-1 rounded border border-neutral-300 bg-neutral-50 px-2 text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
            <button
              type="submit"
              className="h-8 shrink-0 rounded bg-neutral-900 px-3 text-xs font-medium text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
            >
              搜索
            </button>
          </div>
          <select
            name="tradeKind"
            defaultValue={tradeKind}
            aria-label="交易类型筛选"
            className="h-8 rounded border border-neutral-300 bg-neutral-50 px-2 text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          >
            <option value="">全部交易类型</option>
            <option value="sell">出售</option>
            <option value="buy">求购</option>
            <option value="service">服务</option>
            <option value="deal">优惠</option>
          </select>
          <select
            name="tradeStatus"
            defaultValue={tradeStatus}
            aria-label="交易状态筛选"
            className="h-8 rounded border border-neutral-300 bg-neutral-50 px-2 text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          >
            <option value="">全部交易状态</option>
            <option value="Active">进行中</option>
            <option value="Completed">已成交</option>
            <option value="Closed">已关闭</option>
            <option value="Expired">已过期</option>
            <option value="Disputed">争议冻结</option>
          </select>
        </form>

        {!q && !nodeSlug && !author && !tradeKind && !tradeStatus ? (
          <p className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            输入关键词、选择 Node 或指定作者即可开始搜索。
          </p>
        ) : searchResult.items.length === 0 ? (
          <p className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            未找到匹配的公开主题或回复。
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {`共命中 ${searchResult.total} 条公开结果`}
            </p>
            <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {searchResult.items.map((hit) => {
                const href =
                  hit.docType === "reply" && hit.floor
                    ? `/t/${encodeURIComponent(hit.topicPublicId)}?floor=${hit.floor}#reply-${hit.floor}`
                    : `/t/${encodeURIComponent(hit.topicPublicId)}`;

                return (
                  <li key={`${hit.docType}:${hit.docPublicId}`} className="py-3">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                        {hit.docType === "reply" && hit.floor
                          ? `回复 #${hit.floor}`
                          : "主题"}
                      </span>
                      <span>{hit.nodeSlug}</span>
                      <span>·</span>
                      <span>{hit.authorDisplayName}</span>
                      <span>·</span>
                      <time dateTime={hit.createdAt}>
                        {hit.createdAt.slice(0, 16).replace("T", " ")}
                      </time>
                    </div>
                    <Link
                      href={href}
                      className="mt-1 block text-sm font-medium text-neutral-900 hover:underline dark:text-neutral-100"
                    >
                      {hit.title}
                    </Link>
                    {hit.excerpt ? (
                      <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                        {hit.excerpt}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between pt-2 text-xs">
              {searchResult.page > 1 ? (
                <Link
                  href={buildPageHref(searchResult.page - 1)}
                  className="rounded border border-neutral-200 px-2.5 py-1 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
                >
                  上一页
                </Link>
              ) : (
                <span />
              )}
              {searchResult.hasMore ? (
                <Link
                  href={buildPageHref(searchResult.page + 1)}
                  className="rounded border border-neutral-200 px-2.5 py-1 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
                >
                  下一页
                </Link>
              ) : null}
            </div>
          </div>
        )}
      </section>
    </SiteShell>
  );
}
