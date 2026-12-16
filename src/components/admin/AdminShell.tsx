"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  ArrowUpCircle,
  Layers,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";
import { SiteBrandMark } from "@/components/layout/SiteBrandMark";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Badge, Button, buttonVariants, MobileNavigation } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicSiteBranding, SiteBasicSettings } from "@/shared/branding/specs";
import {
  ADMIN_SECTIONS,
  type AdminSectionKey,
  type AdminSectionMeta,
} from "./admin-sections";

export interface AdminViewerInfo {
  publicId: string;
  username: string;
}

const ADMIN_SECTION_ICONS: Record<AdminSectionMeta["key"], LucideIcon> = {
  overview: LayoutDashboard,
  users: Users,
  community: Layers,
  merchants: Store,
  trade: ShieldCheck,
  compliance: Scale,
  settings: Settings,
  audit: ScrollText,
  updates: ArrowUpCircle,
};

export interface AdminShellProps {
  viewer: AdminViewerInfo;
  activePath: "/admin" | "/admin/updates";
  activeSection?: AdminSectionKey;
  branding?: PublicSiteBranding | null;
  siteSettings?: SiteBasicSettings | null;
  children: ReactNode;
}

export function AdminShell({
  viewer,
  activePath,
  activeSection = "overview",
  branding,
  siteSettings,
  children,
}: AdminShellProps) {
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  const currentKey = activePath === "/admin/updates" ? "updates" : activeSection;

  const groupedSections = Array.from(
    ADMIN_SECTIONS.reduce<Map<string, AdminSectionMeta[]>>((acc, item) => {
      const list = acc.get(item.group) ?? [];
      list.push(item);
      acc.set(item.group, list);
      return acc;
    }, new Map())
  );

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      router.push("/admin/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  const mobileLinks = ADMIN_SECTIONS.map((item) => {
    const Icon = ADMIN_SECTION_ICONS[item.key];
    return {
      key: item.key,
      label: item.label,
      href: item.href,
      active: currentKey === item.key,
      icon: <Icon className="h-4 w-4" aria-hidden="true" />,
    };
  });

  return (
    <div className="min-h-screen bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <header className="sticky top-0 z-30 border-b border-[var(--hp-border)] bg-[var(--hp-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-13 max-w-[1360px] items-center justify-between gap-2.5 px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <MobileNavigation title="管理后台导航" links={mobileLinks} className="lg:hidden" />

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="切换后台导航栏"
              className="hidden lg:inline-flex"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{sidebarOpen ? "收起菜单" : "展开菜单"}</span>
            </Button>

            <Link
              href="/admin?section=overview"
              className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-bold tracking-tight text-[var(--hp-text-primary)] no-underline"
            >
              <SiteBrandMark branding={branding} siteName={siteSettings?.siteName} size={24} />
              <Badge variant="warning">管理后台</Badge>
            </Link>

            <span className="hidden truncate text-xs text-[var(--hp-text-muted)] md:inline">
              · {ADMIN_SECTIONS.find((s) => s.key === currentKey)?.label ?? "全站运营与风控控制台"}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className="hidden text-xs text-[var(--hp-text-muted)] md:inline">
              管理员：@{viewer.username}
            </span>
            <ThemeToggle />
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "whitespace-nowrap")}
            >
              <span className="sm:hidden">前台</span>
              <span className="hidden sm:inline">返回前台社区</span>
            </Link>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              loading={loggingOut}
              onClick={() => void handleLogout()}
              className="whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">退出</span>
              <span className="hidden sm:inline">退出登录</span>
            </Button>
          </div>
        </div>
      </header>

      {/* 平板及移动端水平分组切换条 */}
      <nav
        aria-label="后台分区快速切换"
        className="border-b border-[var(--hp-border)] bg-[var(--hp-surface)] px-3 py-2 lg:hidden"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto text-xs">
          {ADMIN_SECTIONS.map((item) => {
            const isActive = currentKey === item.key;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-[var(--hp-radius-md)] px-3 py-1.5 font-medium no-underline transition-colors",
                  isActive
                    ? "border border-[var(--hp-accent)]/35 bg-[var(--hp-accent-soft)] font-semibold text-[var(--hp-accent-fg)]"
                    : "border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)]"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="mx-auto flex w-full max-w-[1360px] gap-5 px-3 py-5 sm:px-4">
        {sidebarOpen ? (
          <aside aria-label="管理后台侧边栏" className="hidden w-56 shrink-0 lg:block">
            <div className="sticky top-17 space-y-4 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3 text-xs">
              {groupedSections.map(([groupTitle, items]) => (
                <div key={groupTitle} className="space-y-1">
                  <div className="px-2 text-xs font-semibold tracking-wide text-[var(--hp-text-muted)]">
                    {groupTitle}
                  </div>
                  <ul className="space-y-0.5">
                    {items.map((item) => {
                      const Icon = ADMIN_SECTION_ICONS[item.key];
                      const isActive = currentKey === item.key;
                      return (
                        <li key={item.key}>
                          <Link
                            href={item.href}
                            aria-current={isActive ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-2 rounded-[var(--hp-radius-md)] px-2.5 py-1.5 transition-colors no-underline",
                              isActive
                                ? "bg-[var(--hp-accent-soft)] font-semibold text-[var(--hp-accent-fg)]"
                                : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                            )}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{item.label}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </aside>
        ) : null}

        <main className="min-w-0 flex-1 space-y-4">{children}</main>
      </div>
    </div>
  );
}
