import Link from "next/link";
import type { ReactNode } from "react";
import { HelpCircle, Plus, Search, Store } from "lucide-react";
import { getServerLocale } from "@/app/_lib/viewer";
import { DailyCheckinCard } from "@/components/engagement/DailyCheckinCard";
import { NotificationBell } from "@/components/notification/NotificationBell";
import {
  Badge,
  buttonVariants,
  Input,
  MobileNavigation,
  Sidebar,
  SidebarSection,
} from "@/components/ui";
import { cn } from "@/design-system";
import { listTopics } from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { resolveAccountIdByPublicId, type PublicSessionUser } from "@/modules/identity";
import type { PublicNode, PublicTab } from "@/modules/taxonomy";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { getDb } from "@/shared/db";
import { t, type LanguageCode } from "@/shared/i18n";
import { SiteBrandMark } from "./SiteBrandMark";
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
  const { settings, branding } = await safeGetPublicSiteConfig();

  const firstTradeTab = tabs.find((tab) => tab.slug === "trade" || tab.name.includes("交易"));
  const firstTradeNode = nodes.find((node) => node.isTradeEnabled);
  const tradeHref = firstTradeTab
    ? `/?tab=${encodeURIComponent(firstTradeTab.slug)}`
    : firstTradeNode
      ? `/n/${encodeURIComponent(firstTradeNode.slug)}`
      : "/trade-intents";

  const mobileLinks = [
    { key: "all", label: t(locale, "nav.allTabs"), href: "/", active: !activeTabSlug && !activeNodeSlug },
    ...tabs.map((tab) => ({
      key: `tab-${tab.slug}`,
      label: tab.name,
      href: `/?tab=${encodeURIComponent(tab.slug)}`,
      active: activeTabSlug === tab.slug,
    })),
    { key: "merchants", label: "商家入驻与认证", href: "/merchants/new", icon: <Store className="h-4 w-4" /> },
    { key: "help", label: "帮助中心", href: "/help", icon: <HelpCircle className="h-4 w-4" /> },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      {/* 统一全站顶部页眉 */}
      <header className="sticky top-0 z-30 border-b border-[var(--hp-border)] bg-[var(--hp-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-13 max-w-6xl items-center justify-between gap-1.5 px-2.5 sm:gap-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-4">
            <MobileNavigation title={`${settings.shortName} 频道导航`} links={mobileLinks} />

            <Link
              href="/"
              className="inline-flex shrink-0 items-center gap-1.5 text-sm font-bold tracking-tight text-[var(--hp-text-primary)] no-underline sm:gap-2 sm:text-base"
            >
              <SiteBrandMark
                branding={branding}
                siteName={settings.siteName}
                size={26}
                labelClassName="text-sm sm:text-base"
              />
            </Link>

            <form action="/search" method="GET" className="hidden w-44 md:block lg:w-64">
              <Input
                type="search"
                name="q"
                size="sm"
                data-shortcut-search
                leadingIcon={<Search className="h-3.5 w-3.5" aria-hidden="true" />}
                placeholder={t(locale, "nav.searchPlaceholder")}
                aria-label={t(locale, "nav.searchPlaceholder")}
              />
            </form>
          </div>

          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <Link
              href="/search"
              aria-label="站内搜索"
              className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "w-8 px-0 md:hidden")}
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>

            <ThemeToggle />

            {viewer ? (
              <>
                <NotificationBell />
                <Link
                  href="/new"
                  className={cn(buttonVariants({ variant: "primary", size: "sm" }), "whitespace-nowrap px-2 sm:px-2.5")}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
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
                  className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "whitespace-nowrap")}
                >
                  {t(locale, "nav.login")}
                </Link>
                <Link
                  href="/register"
                  className={cn(buttonVariants({ variant: "primary", size: "sm" }), "whitespace-nowrap")}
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
          <div className="flex items-center gap-1 overflow-x-auto">
            <Link
              href="/"
              className={cn(
                "shrink-0 border-b-2 px-2.5 py-2.5 text-xs no-underline transition-colors",
                !activeTabSlug && !activeNodeSlug
                  ? "border-[var(--hp-accent)] font-semibold text-[var(--hp-text-primary)]"
                  : "border-transparent font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)]"
              )}
            >
              {t(locale, "nav.allTabs")}
            </Link>
            {tabs.map((tab) => {
              const isActive = activeTabSlug === tab.slug;
              return (
                <Link
                  key={tab.slug}
                  href={`/?tab=${encodeURIComponent(tab.slug)}`}
                  className={cn(
                    "shrink-0 border-b-2 px-2.5 py-2.5 text-xs no-underline transition-colors",
                    isActive
                      ? "border-[var(--hp-accent)] font-semibold text-[var(--hp-text-primary)]"
                      : "border-transparent font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)]"
                  )}
                >
                  {tab.name}
                </Link>
              );
            })}
            {!firstTradeTab && firstTradeNode ? (
              <Link
                href={`/n/${encodeURIComponent(firstTradeNode.slug)}`}
                className={cn(
                  "shrink-0 border-b-2 px-2.5 py-2.5 text-xs no-underline transition-colors",
                  activeNodeSlug === firstTradeNode.slug
                    ? "border-[var(--hp-accent)] font-semibold text-[var(--hp-text-primary)]"
                    : "border-transparent font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)]"
                )}
              >
                交易市场
              </Link>
            ) : null}
          </div>

          <div className="hidden items-center gap-3 text-xs sm:flex">
            <Link
              href="/merchants/new"
              className="text-[var(--hp-text-muted)] no-underline hover:text-[var(--hp-text-primary)]"
            >
              商家入驻
            </Link>
            <Link
              href="/help"
              className="text-[var(--hp-text-muted)] no-underline hover:text-[var(--hp-text-primary)]"
            >
              帮助
            </Link>
          </div>
        </div>
      </nav>

      {/* V2EX / NodeSeek 紧凑高信息密度两栏主区域 */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-4 px-3 py-4 sm:px-4 lg:grid-cols-[minmax(0,1fr)_296px]">
        <main className="min-w-0 space-y-3">{children}</main>

        <Sidebar className="min-w-0 space-y-3">
          {/* 会员状态与签到栏 */}
          <SidebarSection>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-[var(--hp-text-primary)]">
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
              <div className="mt-3 space-y-2 border-t border-[var(--hp-divider)] pt-2.5 text-xs">
                <DailyCheckinCard />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-[var(--hp-text-muted)]">
                  <Link href="/trade-intents" className="hover:text-[var(--hp-text-primary)] hover:underline">
                    交易意向
                  </Link>
                  <Link href="/transactions" className="hover:text-[var(--hp-text-primary)] hover:underline">
                    交易记录
                  </Link>
                  <Link href="/merchants/new" className="hover:text-[var(--hp-text-primary)] hover:underline">
                    商家中心
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2 border-t border-[var(--hp-divider)] pt-2.5 text-xs text-[var(--hp-text-muted)]">
                <p>{t(locale, "sidebar.checkinPlaceholder")}</p>
                <div className="flex items-center gap-2 pt-0.5">
                  <Link href="/register" className={cn(buttonVariants({ variant: "primary", size: "sm" }), "flex-1")}>
                    立即注册
                  </Link>
                  <Link href="/login" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "flex-1")}>
                    账号登录
                  </Link>
                </div>
              </div>
            )}
          </SidebarSection>

          {/* 版块节点导航 */}
          <SidebarSection title={t(locale, "sidebar.nodesTitle")}>
            {nodes.length === 0 ? (
              <p className="text-xs text-[var(--hp-text-muted)]">
                {t(locale, "taxonomy.emptyTabs")}
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {nodes.map((node) => {
                  const isActive = activeNodeSlug === node.slug;
                  return (
                    <Link
                      key={node.slug}
                      href={`/n/${encodeURIComponent(node.slug)}`}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-[var(--hp-radius-md)] border px-2 py-1 text-xs no-underline transition-colors",
                        isActive
                          ? "border-[var(--hp-primary)] bg-[var(--hp-primary)] text-[var(--hp-primary-fg)]"
                          : "border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] text-[var(--hp-text-secondary)] hover:border-[var(--hp-border-strong)] hover:text-[var(--hp-text-primary)]"
                      )}
                    >
                      <span>{node.name}</span>
                      {node.isTradeEnabled ? (
                        <Badge variant="trade" className="px-1 py-0 text-[10px]">
                          {t(locale, "taxonomy.tradeEnabledBadge")}
                        </Badge>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            )}
          </SidebarSection>

          {/* 今日热议（节点筛选页保持专注，主页及讨论流按个人忽略隔离展示） */}
          {!activeNodeSlug ? (
            <SidebarSection
              title={t(locale, "sidebar.hotTopicsTitle")}
              action={
                <Link href="/?sort=hot" className="text-[11px] text-[var(--hp-accent)] hover:underline">
                  更多
                </Link>
              }
            >
              {hotTopics.length === 0 ? (
                <p className="text-xs text-[var(--hp-text-muted)]">
                  {t(locale, "sidebar.hotTopicsEmpty")}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--hp-divider)]">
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
                        <span className="tabular-nums">{topic.replyCount} 回复</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SidebarSection>
          ) : null}
        </Sidebar>
      </div>

      <SiteFooter tradeHref={tradeHref} branding={branding} settings={settings} />
    </div>
  );
}
