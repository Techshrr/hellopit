import Link from "next/link";
import type { ReactNode } from "react";
import { HelpCircle, Store } from "lucide-react";
import { getServerLocale } from "@/app/_lib/viewer";
import { DailyCheckinCard } from "@/components/engagement/DailyCheckinCard";
import { Badge, buttonVariants, MobileNavigation, Sidebar, SidebarSection } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicSessionUser } from "@/modules/identity";
import type { PublicNode, PublicTab } from "@/modules/taxonomy";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { t, type LanguageCode } from "@/shared/i18n";
import { AppHeader } from "./AppHeader";
import { SiteFooter } from "./SiteFooter";

export interface SiteShellProps {
  tabs: PublicTab[];
  nodes: PublicNode[];
  activeTabSlug?: string;
  activeNodeSlug?: string;
  viewer?: PublicSessionUser | null;
  locale?: LanguageCode;
  hideSidebar?: boolean;
  hideSidebarNodes?: boolean;
  sidebarExtra?: ReactNode;
  children: ReactNode;
}

/**
 * 次级路由兼容壳层（统一单行 AppHeader，已全面移除双层横排导航条）。
 */
export async function SiteShell({
  tabs,
  nodes,
  activeTabSlug,
  activeNodeSlug,
  viewer = null,
  locale: explicitLocale,
  hideSidebar = false,
  hideSidebarNodes = false,
  sidebarExtra,
  children,
}: SiteShellProps) {
  const locale = explicitLocale ?? (await getServerLocale());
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
    { key: "merchants", label: "商家入驻", href: "/merchants/new", icon: <Store className="h-4 w-4" /> },
    { key: "help", label: "帮助中心", href: "/help", icon: <HelpCircle className="h-4 w-4" /> },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <AppHeader
        viewer={viewer}
        branding={branding}
        settings={settings}
        maxWidthClass="max-w-6xl"
        mobileNavTrigger={<MobileNavigation title={`${settings.shortName} 导航`} links={mobileLinks} />}
      />

      <div
        className={cn(
          "mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-6",
          hideSidebar ? "" : "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_272px]"
        )}
      >
        <main className="min-w-0 space-y-4">{children}</main>

        {!hideSidebar ? (
          <Sidebar className="min-w-0 space-y-4">
            <SidebarSection>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[var(--hp-text-primary)]">
                    {viewer ? viewer.username : `欢迎来到 ${settings.shortName}`}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--hp-text-muted)]">
                    {viewer
                      ? t(locale, "sidebar.memberBadge", { trustLevel: viewer.trustLevel })
                      : "技术交流与轻量交易协作社区"}
                  </p>
                </div>
                {viewer ? (
                  <Link
                    href={`/u/${encodeURIComponent(viewer.username)}`}
                    className="shrink-0 text-xs font-medium text-[var(--hp-accent-fg)] hover:underline"
                  >
                    个人主页
                  </Link>
                ) : null}
              </div>

              {viewer ? (
                <div className="mt-3 space-y-2 border-t border-[var(--hp-divider)] pt-2.5 text-xs">
                  <DailyCheckinCard />
                </div>
              ) : (
                <div className="mt-3 flex gap-2 border-t border-[var(--hp-divider)] pt-3 text-xs">
                  <Link href="/register" className={cn(buttonVariants({ variant: "primary", size: "sm" }), "flex-1")}>
                    加入社区
                  </Link>
                  <Link href="/login" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "flex-1")}>
                    登录
                  </Link>
                </div>
              )}
            </SidebarSection>

            {sidebarExtra}

            {!hideSidebarNodes && nodes.length > 0 ? (
              <SidebarSection title="社区版块">
                <div className="flex flex-wrap gap-1.5">
                  {nodes.map((node) => {
                    const isActive = activeNodeSlug === node.slug;
                    return (
                      <Link
                        key={node.slug}
                        href={`/n/${encodeURIComponent(node.slug)}`}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-[var(--hp-radius-md)] border px-2.5 py-1 text-xs no-underline transition-colors",
                          isActive
                            ? "border-[var(--hp-primary)] bg-[var(--hp-primary)] text-[var(--hp-primary-fg)]"
                            : "border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)]"
                        )}
                      >
                        <span>{node.name}</span>
                        {node.isTradeEnabled ? <Badge variant="trade">交易</Badge> : null}
                      </Link>
                    );
                  })}
                </div>
              </SidebarSection>
            ) : null}
          </Sidebar>
        ) : null}
      </div>

      <SiteFooter tradeHref={tradeHref} branding={branding} settings={settings} maxWidthClass="max-w-6xl" />
    </div>
  );
}
