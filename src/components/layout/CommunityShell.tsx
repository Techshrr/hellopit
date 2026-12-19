import Link from "next/link";
import type { ReactNode } from "react";
import { Compass, HelpCircle, LayoutGrid, Store } from "lucide-react";
import { DailyCheckinCard } from "@/components/engagement/DailyCheckinCard";
import { Badge, buttonVariants, MobileNavigation, Sidebar, SidebarSection, TimeZoneProvider } from "@/components/ui";
import { cn } from "@/design-system";
import { listTopics } from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { resolveAccountIdByPublicId, type PublicSessionUser } from "@/modules/identity";
import type { PublicNode, PublicTab } from "@/modules/taxonomy";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { getDb } from "@/shared/db";
import { AppHeader } from "./AppHeader";
import { SiteFooter } from "./SiteFooter";

export interface CommunityShellProps {
  tabs: PublicTab[];
  nodes: PublicNode[];
  activeTabSlug?: string;
  activeNodeSlug?: string;
  viewer?: PublicSessionUser | null;
  rightSidebarExtra?: ReactNode;
  children: ReactNode;
}

/**
 * 原创社区布局（CommunityShell）：
 * 单行极简顶栏 + 桌面左侧固定导航（分类与版块树）+ 中央宽阔内容流 + 精炼右侧动态区。
 */
export async function CommunityShell({
  tabs,
  nodes,
  activeTabSlug,
  activeNodeSlug,
  viewer = null,
  rightSidebarExtra,
  children,
}: CommunityShellProps) {
  const db = getDb();
  let excludeTopicIds: number[] = [];
  if (viewer && !activeNodeSlug) {
    const accountId = await resolveAccountIdByPublicId(db, viewer.publicId).catch(() => null);
    if (accountId) {
      excludeTopicIds = await listIgnoredTopicIds(db, accountId).catch(() => []);
    }
  }

  const [hotTopicsResult, { settings, branding }] = await Promise.all([
    !activeNodeSlug
      ? listTopics(db, {
          sort: "hot",
          tabSlug: activeTabSlug,
          excludeTopicIds,
          page: 1,
          pageSize: 12,
        }).catch(() => ({ items: [] }))
      : Promise.resolve({ items: [] }),
    safeGetPublicSiteConfig(),
  ]);
  // 仅保留具备真实互动（有回复或有赞同）的帖子进入「今日热议」，避免机械重复新帖列表
  const hotTopics = hotTopicsResult.items
    .filter((topic) => topic.replyCount > 0 || topic.upvoteCount > 0)
    .slice(0, 5);

  const firstTradeTab = tabs.find((tab) => tab.slug === "trade" || tab.name.includes("交易"));
  const firstTradeNode = nodes.find((node) => node.isTradeEnabled);
  const tradeHref = firstTradeTab
    ? `/?tab=${encodeURIComponent(firstTradeTab.slug)}`
    : firstTradeNode
      ? `/n/${encodeURIComponent(firstTradeNode.slug)}`
      : "/trade-intents";

  const mobileLinks = [
    { key: "all", label: "全部讨论", href: "/", active: !activeTabSlug && !activeNodeSlug },
    ...tabs.map((tab) => ({
      key: `tab-${tab.slug}`,
      label: tab.name,
      href: `/?tab=${encodeURIComponent(tab.slug)}`,
      active: activeTabSlug === tab.slug,
    })),
    ...nodes.map((node) => ({
      key: `node-${node.slug}`,
      label: `# ${node.name}`,
      href: `/n/${encodeURIComponent(node.slug)}`,
      active: activeNodeSlug === node.slug,
    })),
    { key: "merchants", label: "商家入驻", href: "/merchants/new", icon: <Store className="h-4 w-4" /> },
    { key: "help", label: "帮助中心", href: "/help", icon: <HelpCircle className="h-4 w-4" /> },
  ];

  return (
    <TimeZoneProvider timeZone={viewer?.timeZone}>
    <div className="flex min-h-screen flex-col bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <AppHeader
        viewer={viewer}
        branding={branding}
        settings={settings}
        maxWidthClass="max-w-7xl"
        mobileNavTrigger={<MobileNavigation title={`${settings.shortName} 导航`} links={mobileLinks} />}
      />

      <div className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 px-3 py-6 sm:px-6 lg:grid-cols-[216px_minmax(0,1fr)_272px]">
        {/* 左侧轻量固定导航 */}
        <aside aria-label="社区分类与版块导航" className="hidden lg:block">
          <div className="sticky top-20 space-y-5">
            <nav className="space-y-1">
              <Link
                href="/"
                className={cn(
                  "flex items-center gap-2.5 rounded-[var(--hp-radius-md)] px-3 py-2 text-sm no-underline transition-colors",
                  !activeTabSlug && !activeNodeSlug
                    ? "bg-[var(--hp-surface)] font-semibold text-[var(--hp-text-primary)] shadow-[var(--hp-shadow-sm)] ring-1 ring-[var(--hp-border)]"
                    : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                )}
              >
                <Compass className="h-4 w-4 shrink-0 text-[var(--hp-accent)]" aria-hidden="true" />
                <span>全部讨论</span>
              </Link>

              {tabs.map((tab) => {
                const active = activeTabSlug === tab.slug && !activeNodeSlug;
                return (
                  <Link
                    key={tab.slug}
                    href={`/?tab=${encodeURIComponent(tab.slug)}`}
                    className={cn(
                      "flex items-center justify-between rounded-[var(--hp-radius-md)] px-3 py-2 text-sm no-underline transition-colors",
                      active
                        ? "bg-[var(--hp-surface)] font-semibold text-[var(--hp-text-primary)] shadow-[var(--hp-shadow-sm)] ring-1 ring-[var(--hp-border)]"
                        : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                    )}
                  >
                    <span className="truncate">{tab.name}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="space-y-1.5 border-t border-[var(--hp-divider)] pt-4">
              <div className="flex items-center gap-1.5 px-3 text-xs font-semibold text-[var(--hp-text-muted)]">
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>社区版块</span>
              </div>
              {nodes.length === 0 ? (
                <p className="px-3 text-xs text-[var(--hp-text-muted)]">暂无可用版块</p>
              ) : (
                <ul className="space-y-0.5">
                  {nodes.map((node) => {
                    const active = activeNodeSlug === node.slug;
                    return (
                      <li key={node.slug}>
                        <Link
                          href={`/n/${encodeURIComponent(node.slug)}`}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-[var(--hp-radius-md)] px-3 py-1.5 text-xs no-underline transition-colors",
                            active
                              ? "bg-[var(--hp-accent-soft)] font-semibold text-[var(--hp-accent-fg)]"
                              : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                          )}
                        >
                          <span className="truncate">{node.name}</span>
                          {node.isTradeEnabled ? <Badge variant="trade">交易</Badge> : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="space-y-1 border-t border-[var(--hp-divider)] pt-4 text-xs">
              <Link
                href="/merchants/new"
                className="flex items-center gap-2 rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-muted)] no-underline hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
              >
                <Store className="h-3.5 w-3.5" aria-hidden="true" />
                <span>商家入驻</span>
              </Link>
              <Link
                href="/help"
                className="flex items-center gap-2 rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-muted)] no-underline hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>帮助中心</span>
              </Link>
            </div>
          </div>
        </aside>

        {/* 中央宽阔内容流 */}
        <main className="min-w-0 space-y-4">{children}</main>

        {/* 右侧精炼动态区 */}
        <Sidebar className="min-w-0 space-y-4">
          {viewer ? (
            <SidebarSection>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[var(--hp-text-primary)]">
                    {viewer.username}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
                    {`信任等级 ${viewer.trustLevel} 级 · 日常签到`}
                  </div>
                </div>
                <Link
                  href="/center"
                  className={cn(buttonVariants({ variant: "secondary", size: "xs" }), "shrink-0")}
                >
                  个人中心
                </Link>
              </div>
              <div className="mt-3 border-t border-[var(--hp-divider)] pt-3">
                <DailyCheckinCard />
              </div>
            </SidebarSection>
          ) : (
            <SidebarSection>
              <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
                {`加入 ${settings.shortName}`}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--hp-text-muted)]">
                严谨有序的技术交流与轻量交易协作社区。登录后可发帖讨论、参与签到并管理个人交易。
              </p>
              <div className="mt-3 flex items-center gap-2">
                <Link
                  href="/register"
                  className={cn(buttonVariants({ variant: "primary", size: "sm" }), "flex-1")}
                >
                  创建账号
                </Link>
                <Link
                  href="/login"
                  className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "flex-1")}
                >
                  登录
                </Link>
              </div>
            </SidebarSection>
          )}

          {rightSidebarExtra}

          {!activeNodeSlug ? (
            <SidebarSection
              title="今日热议"
              action={
                <Link href="/?sort=hot" className="text-xs text-[var(--hp-accent-fg)] hover:underline">
                  更多
                </Link>
              }
            >
              {hotTopics.length === 0 ? (
                <p className="text-xs leading-relaxed text-[var(--hp-text-muted)]">
                  暂无热门讨论，欢迎前往任意话题率先回复。
                </p>
              ) : (
                <ul className="divide-y divide-[var(--hp-divider)]">
                  {hotTopics.map((topic, index) => (
                    <li key={topic.publicId} className="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0">
                      <span
                        className={cn(
                          "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--hp-radius-sm)] text-[11px] font-semibold tabular-nums",
                          index < 3
                            ? "bg-[var(--hp-accent-soft)] text-[var(--hp-accent-fg)]"
                            : "bg-[var(--hp-surface-sunken)] text-[var(--hp-text-muted)]"
                        )}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/t/${encodeURIComponent(topic.publicId)}`}
                          className="line-clamp-2 text-xs font-medium leading-snug text-[var(--hp-text-secondary)] hover:text-[var(--hp-accent-fg)] hover:underline"
                          title={topic.title}
                        >
                          {topic.title}
                        </Link>
                        <div className="mt-1 flex items-center gap-2 text-xs text-[var(--hp-text-muted)]">
                          <span className="truncate">{topic.node.name}</span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0 tabular-nums">{topic.replyCount} 回复</span>
                          {topic.upvoteCount > 0 ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="shrink-0 tabular-nums">{topic.upvoteCount} 赞</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SidebarSection>
          ) : null}
        </Sidebar>
      </div>

      <SiteFooter tradeHref={tradeHref} branding={branding} settings={settings} maxWidthClass="max-w-7xl" />
    </div>
    </TimeZoneProvider>
  );
}
