import Link from "next/link";
import type { ReactNode } from "react";
import { getServerLocale } from "@/app/_lib/viewer";
import { DailyCheckinCard } from "@/components/engagement/DailyCheckinCard";
import { NotificationBell } from "@/components/notification/NotificationBell";
import { listTopics } from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { resolveAccountIdByPublicId, type PublicSessionUser } from "@/modules/identity";
import type { PublicNode, PublicTab } from "@/modules/taxonomy";
import { getDb } from "@/shared/db";
import { t, type LanguageCode } from "@/shared/i18n";
import { SiteFooter } from "./SiteFooter";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

export interface SiteShellProps {
  tabs: PublicTab[];
  nodes: PublicNode[];
  activeTabSlug?: string;
  activeNodeSlug?: string;
  viewer?: PublicSessionUser | null;
  locale?: LanguageCode;
  children: ReactNode;
}

export async function SiteShell({
  tabs,
  nodes,
  activeTabSlug,
  activeNodeSlug,
  viewer = null,
  locale: explicitLocale,
  children,
}: SiteShellProps) {
  const locale = explicitLocale ?? (await getServerLocale());

  const db = getDb();
  let excludeTopicIds: number[] = [];
  if (viewer && !activeNodeSlug) {
    const accountId = await resolveAccountIdByPublicId(db, viewer.publicId).catch(() => null);
    if (accountId) {
      excludeTopicIds = await listIgnoredTopicIds(db, accountId).catch(() => []);
    }
  }

  const hotTopicsResult = !activeNodeSlug
    ? await listTopics(db, {
        sort: "hot",
        tabSlug: activeTabSlug,
        excludeTopicIds,
        page: 1,
        pageSize: 6,
      }).catch(() => ({ items: [] }))
    : { items: [] };
  const hotTopics = hotTopicsResult.items;

  const firstTradeTab = tabs.find((tab) => tab.slug === "trade" || tab.name.includes("交易"));
  const firstTradeNode = nodes.find((node) => node.isTradeEnabled);
  const tradeHref = firstTradeTab
    ? `/?tab=${encodeURIComponent(firstTradeTab.slug)}`
    : firstTradeNode
      ? `/n/${encodeURIComponent(firstTradeNode.slug)}`
      : "/trade-intents";

  return (
    <div className="flex min-h-screen flex-col bg-[var(--hp-bg)] text-[var(--hp-text)]">
      {/* 统一全站顶部页眉 */}
      <header className="sticky top-0 z-30 border-b border-[var(--hp-border)] bg-[var(--hp-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-13 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <Link
              href="/"
              className="inline-flex shrink-0 items-center gap-2 text-base font-bold tracking-tight text-[var(--hp-text)] no-underline"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-xs font-bold text-white dark:bg-slate-100 dark:text-slate-900">
                H
              </span>
              <span>{t(locale, "site.name")}</span>
            </Link>

            <form action="/search" method="GET" className="hidden w-56 md:block lg:w-64">
              <div className="relative">
                <input
                  type="search"
                  name="q"
                  data-shortcut-search
                  placeholder={t(locale, "nav.searchPlaceholder")}
                  aria-label={t(locale, "nav.searchPlaceholder")}
                  className="hp-input h-8 px-2.5 text-xs"
                />
              </div>
            </form>
          </div>

          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/search"
              aria-label="站内搜索"
              className="hp-btn hp-btn-secondary hp-btn-sm md:hidden"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </Link>

            <ThemeToggle />

            {viewer ? (
              <>
                <NotificationBell />
                <Link
                  href="/new"
                  className="hp-btn hp-btn-primary hp-btn-sm whitespace-nowrap"
                >
                  <span className="sm:hidden">发帖</span>
                  <span className="hidden sm:inline">{t(locale, "nav.newTopic")}</span>
                </Link>
                <UserMenu
                  username={viewer.username}
                  trustLevel={viewer.trustLevel}
                  role={viewer.role}
                />
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hp-btn hp-btn-secondary hp-btn-sm whitespace-nowrap"
                >
                  {t(locale, "nav.login")}
                </Link>
                <Link
                  href="/register"
                  className="hp-btn hp-btn-primary hp-btn-sm whitespace-nowrap"
                >
                  {t(locale, "nav.register")}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 顶层频道导航栏 */}
      <nav
        aria-label="主频道导航"
        className="border-b border-[var(--hp-border)] bg-[var(--hp-surface)]"
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 sm:px-4">
          <div className="flex items-center gap-1 overflow-x-auto py-2">
            <Link
              href="/"
              className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium no-underline transition-colors ${
                !activeTabSlug && !activeNodeSlug
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                  : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
              }`}
            >
              {t(locale, "nav.allTabs")}
            </Link>
            {tabs.map((tab) => {
              const isActive = activeTabSlug === tab.slug;
              return (
                <Link
                  key={tab.slug}
                  href={`/?tab=${encodeURIComponent(tab.slug)}`}
                  className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium no-underline transition-colors ${
                    isActive
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                      : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
                  }`}
                >
                  {tab.name}
                </Link>
              );
            })}
            {!firstTradeTab && firstTradeNode ? (
              <Link
                href={`/n/${encodeURIComponent(firstTradeNode.slug)}`}
                className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium no-underline transition-colors ${
                  activeNodeSlug === firstTradeNode.slug
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
                }`}
              >
                交易市场
              </Link>
            ) : null}
          </div>

          <div className="hidden items-center gap-3 text-xs sm:flex">
            <Link
              href="/merchants/new"
              className="text-[var(--hp-text-muted)] no-underline hover:text-[var(--hp-text)]"
            >
              商家入驻
            </Link>
            <Link
              href="/help"
              className="text-[var(--hp-text-muted)] no-underline hover:text-[var(--hp-text)]"
            >
              帮助
            </Link>
          </div>
        </div>
      </nav>

      {/* V2EX / NodeSeek 紧凑高信息密度两栏主区域 */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-4 px-3 py-4 sm:px-4 lg:grid-cols-[minmax(0,1fr)_296px]">
        <main className="min-w-0 space-y-3">{children}</main>

        <aside className="min-w-0 space-y-3">
          {/* 会员状态与签到栏 */}
          <section className="rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-[var(--hp-text)]">
                  {viewer ? viewer.username : t(locale, "sidebar.welcomeTitle")}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--hp-text-muted)]">
                  {viewer
                    ? t(locale, "sidebar.memberBadge", { trustLevel: viewer.trustLevel })
                    : t(locale, "sidebar.welcomeDesc")}
                </p>
              </div>
              {viewer ? (
                <Link
                  href={`/u/${encodeURIComponent(viewer.username)}`}
                  className="shrink-0 text-xs font-medium text-[var(--hp-accent)] hover:underline"
                >
                  主页
                </Link>
              ) : null}
            </div>

            {viewer ? (
              <div className="mt-3 space-y-2 border-t border-[var(--hp-border)] pt-2.5 text-xs">
                <DailyCheckinCard />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-[var(--hp-text-muted)]">
                  <Link href="/trade-intents" className="hover:text-[var(--hp-text)] hover:underline">
                    交易意向
                  </Link>
                  <Link href="/transactions" className="hover:text-[var(--hp-text)] hover:underline">
                    交易记录
                  </Link>
                  <Link href="/merchants/new" className="hover:text-[var(--hp-text)] hover:underline">
                    商家中心
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2 border-t border-[var(--hp-border)] pt-2.5 text-xs text-[var(--hp-text-muted)]">
                <p>{t(locale, "sidebar.checkinPlaceholder")}</p>
                <div className="flex items-center gap-2 pt-0.5">
                  <Link href="/register" className="hp-btn hp-btn-primary hp-btn-sm flex-1">
                    立即注册
                  </Link>
                  <Link href="/login" className="hp-btn hp-btn-secondary hp-btn-sm flex-1">
                    账号登录
                  </Link>
                </div>
              </div>
            )}
          </section>

          {/* 版块节点导航 */}
          <section className="rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3.5">
            <h2 className="text-xs font-semibold tracking-wide text-[var(--hp-text-muted)]">
              {t(locale, "sidebar.nodesTitle")}
            </h2>
            {nodes.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--hp-text-muted)]">
                {t(locale, "taxonomy.emptyTabs")}
              </p>
            ) : (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {nodes.map((node) => {
                  const isActive = activeNodeSlug === node.slug;
                  return (
                    <Link
                      key={node.slug}
                      href={`/n/${encodeURIComponent(node.slug)}`}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs no-underline transition-colors ${
                        isActive
                          ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                          : "border-[var(--hp-border)] bg-[var(--hp-surface-subtle)] text-[var(--hp-text-secondary)] hover:border-[var(--hp-border-strong)] hover:text-[var(--hp-text)]"
                      }`}
                    >
                      <span>{node.name}</span>
                      {node.isTradeEnabled ? (
                        <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium leading-none text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                          {t(locale, "taxonomy.tradeEnabledBadge")}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* 今日热议（节点筛选页保持专注，主页及讨论流按个人忽略隔离展示） */}
          {!activeNodeSlug ? (
            <section className="rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wide text-[var(--hp-text-muted)]">
                  {t(locale, "sidebar.hotTopicsTitle")}
                </h2>
                <Link
                  href="/?sort=hot"
                  className="text-[11px] text-[var(--hp-accent)] hover:underline"
                >
                  更多
                </Link>
              </div>
              {hotTopics.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--hp-text-muted)]">
                  {t(locale, "sidebar.hotTopicsEmpty")}
                </p>
              ) : (
                <ul className="mt-2.5 divide-y divide-[var(--hp-border)]">
                  {hotTopics.map((topic) => (
                    <li key={topic.publicId} className="py-1.5 first:pt-0 last:pb-0">
                      <Link
                        href={`/t/${encodeURIComponent(topic.publicId)}`}
                        className="block truncate text-xs font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-accent)] hover:underline"
                        title={topic.title}
                      >
                        {topic.title}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--hp-text-muted)]">
                        <span>{topic.node.name}</span>
                        <span>·</span>
                        <span className="hp-tabular">{topic.replyCount} 回复</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </aside>
      </div>

      <SiteFooter tradeHref={tradeHref} />
    </div>
  );
}
