import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { CommunityShell } from "@/components/layout/CommunityShell";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  List,
  ListItem,
  NativeSelect,
} from "@/components/ui";
import { cn } from "@/design-system";
import { getSearchDeps, searchPublicContent } from "@/modules/search";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { formatDateTimeCn } from "@/shared/copy/labels";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `站内搜索 — ${zhCN.site.name}`,
  description: `在 ${zhCN.site.name} 中搜索公开帖子与回复内容`,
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
    <CommunityShell
      tabs={tabs}
      nodes={nodes}
      activeNodeSlug={nodeSlug || undefined}
      viewer={viewer}
    >
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-base">站内搜索</CardTitle>
          <CardDescription>
            检索公开帖子与回复内容（自动排除已撤回、隐藏或受限信息）。
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <form action="/search" method="GET" className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <Input
                type="search"
                name="q"
                size="sm"
                defaultValue={q}
                placeholder="关键词…"
                aria-label="搜索关键词"
                leadingIcon={<Search className="h-3.5 w-3.5" aria-hidden="true" />}
              />
            </div>

            <NativeSelect
              selectSize="sm"
              name="node"
              defaultValue={nodeSlug}
              aria-label="按版块筛选"
            >
              <option value="">全部版块</option>
              {nodes.map((node) => (
                <option key={node.slug} value={node.slug}>
                  {node.name}
                </option>
              ))}
            </NativeSelect>

            <div className="flex gap-2">
              <Input
                type="text"
                name="author"
                size="sm"
                defaultValue={author}
                placeholder="作者用户名"
                aria-label="按作者筛选"
                className="min-w-0 flex-1"
              />
              <Button type="submit" size="sm" className="shrink-0">
                搜索
              </Button>
            </div>

            <NativeSelect
              selectSize="sm"
              name="tradeKind"
              defaultValue={tradeKind}
              aria-label="交易类型筛选"
            >
              <option value="">全部交易类型</option>
              <option value="sell">出售</option>
              <option value="buy">求购</option>
              <option value="service">服务</option>
              <option value="deal">优惠</option>
            </NativeSelect>

            <NativeSelect
              selectSize="sm"
              name="tradeStatus"
              defaultValue={tradeStatus}
              aria-label="交易状态筛选"
            >
              <option value="">全部交易状态</option>
              <option value="Active">进行中</option>
              <option value="Completed">已成交</option>
              <option value="Closed">已关闭</option>
              <option value="Expired">已过期</option>
              <option value="Disputed">争议冻结</option>
            </NativeSelect>
          </form>

          {!q && !nodeSlug && !author && !tradeKind && !tradeStatus ? (
            <EmptyState
              compact
              icon={<Search className="h-4 w-4" />}
              title="准备就绪"
              description="输入关键词、选择版块或指定作者即可开始搜索。"
            />
          ) : searchResult.items.length === 0 ? (
            <EmptyState
              compact
              title="未找到匹配结果"
              description="未找到匹配的公开帖子或回复，请尝试更换筛选条件。"
            />
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[var(--hp-text-muted)] tabular-nums">
                {`共命中 ${searchResult.total} 条公开结果`}
              </p>
              <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                {searchResult.items.map((hit) => {
                  const href =
                    hit.docType === "reply" && hit.floor
                      ? `/t/${encodeURIComponent(hit.topicPublicId)}?floor=${hit.floor}#reply-${hit.floor}`
                      : `/t/${encodeURIComponent(hit.topicPublicId)}`;

                  return (
                    <ListItem key={`${hit.docType}:${hit.docPublicId}`}>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--hp-text-muted)]">
                        <Badge variant={hit.docType === "reply" ? "info" : "neutral"}>
                          {hit.docType === "reply" && hit.floor ? `回复 #${hit.floor}` : "帖子"}
                        </Badge>
                        <span>{hit.nodeSlug}</span>
                        <span>·</span>
                        <span>{hit.authorDisplayName}</span>
                        <span>·</span>
                        <time dateTime={hit.createdAt} className="tabular-nums">
                          {formatDateTimeCn(hit.createdAt)}
                        </time>
                      </div>
                      <Link
                        href={href}
                        className="mt-1 block text-sm font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
                      >
                        {hit.title}
                      </Link>
                      {hit.excerpt ? (
                        <p className="mt-1 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
                          {hit.excerpt}
                        </p>
                      ) : null}
                    </ListItem>
                  );
                })}
              </List>

              <div className="flex items-center justify-between pt-1 text-xs">
                {searchResult.page > 1 ? (
                  <Link
                    href={buildPageHref(searchResult.page - 1)}
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    上一页
                  </Link>
                ) : (
                  <span />
                )}
                {searchResult.hasMore ? (
                  <Link
                    href={buildPageHref(searchResult.page + 1)}
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    下一页
                  </Link>
                ) : null}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </CommunityShell>
  );
}
