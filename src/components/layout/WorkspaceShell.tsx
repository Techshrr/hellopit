import Link from "next/link";
import type { ReactNode } from "react";
import { MobileNavigation, TimeZoneProvider } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicSessionUser } from "@/modules/identity";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { AppHeader } from "./AppHeader";
import { SiteFooter } from "./SiteFooter";

export interface WorkspaceNavItem {
  key: string;
  label: string;
  href: string;
  badge?: string;
  danger?: boolean;
}

export interface WorkspaceShellProps {
  viewer?: PublicSessionUser | null;
  title: string;
  subtitle?: string;
  navItems: WorkspaceNavItem[];
  activeKey: string;
  navFooter?: ReactNode;
  children: ReactNode;
}

/**
 * 工作台布局壳层（WorkspaceShell）：
 * 服务个人中心、账户设置 8 子页、交易工作台、商家后台与通知中心，
 * 采用「单行顶栏 + 左侧专属功能侧栏 + 右侧宽阔操作区」，完全脱离社区讨论热议与分类栏。
 */
export async function WorkspaceShell({
  viewer = null,
  title,
  subtitle,
  navItems,
  activeKey,
  navFooter,
  children,
}: WorkspaceShellProps) {
  const { settings, branding } = await safeGetPublicSiteConfig();

  const mobileLinks = [
    ...navItems.map((item) => ({
      key: item.key,
      label: item.label,
      href: item.href,
      active: item.key === activeKey,
    })),
    { key: "back-home", label: "返回社区首页", href: "/" },
  ];

  return (
    <TimeZoneProvider timeZone={viewer?.timeZone}>
    <div className="flex min-h-screen flex-col bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <AppHeader
        viewer={viewer}
        branding={branding}
        settings={settings}
        maxWidthClass="max-w-6xl"
        mobileNavTrigger={<MobileNavigation title={title} links={mobileLinks} />}
      />

      <div className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[224px_minmax(0,1fr)]">
          {/* 桌面左侧导航 */}
          <aside className="hidden lg:block">
            <div className="sticky top-20 space-y-4">
              <div className="px-2">
                <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">{title}</h2>
                {subtitle ? (
                  <p className="mt-1 text-xs leading-relaxed text-[var(--hp-text-muted)]">
                    {subtitle}
                  </p>
                ) : null}
              </div>

              <nav aria-label={title} className="space-y-1">
                {navItems.map((item) => {
                  const active = item.key === activeKey;
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-[var(--hp-radius-md)] px-3 py-2 text-sm no-underline transition-colors",
                        active
                          ? "bg-[var(--hp-surface)] font-semibold text-[var(--hp-accent-fg)] shadow-[var(--hp-shadow-sm)] ring-1 ring-[var(--hp-border)]"
                          : item.danger
                            ? "text-[var(--hp-error-fg)] hover:bg-[var(--hp-error-bg)]"
                            : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                      )}
                    >
                      <span className="truncate">{item.label}</span>
                      {item.badge ? (
                        <span className="rounded-full bg-[var(--hp-surface-sunken)] px-2 py-0.5 text-xs text-[var(--hp-text-muted)] tabular-nums">
                          {item.badge}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </nav>

              {navFooter ? (
                <div className="border-t border-[var(--hp-divider)] pt-3">{navFooter}</div>
              ) : null}
            </div>
          </aside>

          {/* 移动端横向快捷导航 */}
          <div className="space-y-3 lg:hidden">
            <div>
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">{title}</h2>
              {subtitle ? (
                <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">{subtitle}</p>
              ) : null}
            </div>
            <div className="relative">
              <nav
                aria-label={title}
                className="flex gap-1.5 overflow-x-auto pb-1 pr-6"
              >
                {navItems.map((item) => {
                  const active = item.key === activeKey;
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium no-underline transition-colors",
                        active
                          ? "border-[var(--hp-accent)] bg-[var(--hp-accent-soft)] text-[var(--hp-accent-fg)]"
                          : item.danger
                            ? "border-[var(--hp-error-border)] bg-[var(--hp-surface)] text-[var(--hp-error-fg)]"
                            : "border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-secondary)]"
                      )}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-[var(--hp-bg)] via-[var(--hp-bg)]/80 to-transparent"
              />
            </div>
            {navFooter ? (
              <div className="pt-0.5 text-xs text-[var(--hp-text-muted)]">
                {navFooter}
              </div>
            ) : null}
          </div>

          {/* 右侧宽阔工作区 */}
          <main className="min-w-0 space-y-5">{children}</main>
        </div>
      </div>

      <SiteFooter variant="compact" branding={branding} settings={settings} maxWidthClass="max-w-6xl" />
    </div>
    </TimeZoneProvider>
  );
}
