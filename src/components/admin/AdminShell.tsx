"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Badge, Button, buttonVariants, HelloPitLogoMark, MobileNavigation } from "@/components/ui";
import { cn } from "@/design-system";

export interface AdminViewerInfo {
  publicId: string;
  username: string;
}

export interface AdminShellProps {
  viewer: AdminViewerInfo;
  activePath: "/admin" | "/admin/updates";
  children: ReactNode;
}

interface AdminNavItem {
  href: string;
  label: string;
}

const ADMIN_NAV_GROUPS: Array<{ title: string; items: AdminNavItem[] }> = [
  {
    title: "总览与安全门禁",
    items: [
      { href: "/admin#admin-overview", label: "运营概览" },
      { href: "/admin#admin-reauth", label: "高敏密码重验证" },
      { href: "/admin#admin-email-allowlist", label: "邮箱域名白名单" },
    ],
  },
  {
    title: "社区与用户治理",
    items: [
      { href: "/admin#admin-taxonomy", label: "版块与节点编排" },
      { href: "/admin#admin-moderators", label: "版主权限委任" },
      { href: "/admin#admin-trust-level", label: "信任等级覆盖" },
      { href: "/admin#admin-registration", label: "注册准入与邀请码" },
      { href: "/admin#admin-config", label: "全站系统参数" },
    ],
  },
  {
    title: "商家与交易合规",
    items: [
      { href: "/admin#admin-merchant-applications", label: "商家认证审核" },
      { href: "/admin#admin-merchant-governance", label: "商家状态与失联恢复" },
      { href: "/admin#admin-jurisdictions", label: "地区准入策略" },
      { href: "/admin#admin-legal-documents", label: "法律政策版本" },
      { href: "/admin#admin-privacy-requests", label: "隐私权利请求" },
      { href: "/admin#admin-trade-governance", label: "交易举报与评价治理" },
      { href: "/admin#admin-audit-logs", label: "不可篡改审计日志" },
    ],
  },
  {
    title: "系统运维",
    items: [{ href: "/admin/updates", label: "在线更新中心" }],
  },
];

export function AdminShell({ viewer, activePath, children }: AdminShellProps) {
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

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

  const mobileLinks = ADMIN_NAV_GROUPS.flatMap((group) =>
    group.items.map((item) => ({
      key: item.href,
      label: item.label,
      href: item.href,
      active:
        item.href === "/admin/updates"
          ? activePath === "/admin/updates"
          : activePath === "/admin" && item.href === "/admin#admin-overview",
    }))
  );

  return (
    <div className="min-h-screen bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <header className="sticky top-0 z-30 border-b border-[var(--hp-border)] bg-[var(--hp-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-12 max-w-[1360px] items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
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
              href="/admin"
              className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-bold tracking-tight text-[var(--hp-text-primary)] no-underline"
            >
              <HelloPitLogoMark size={24} />
              <span>HelloPit</span>
              <Badge variant="warning">管理后台</Badge>
            </Link>
            <span className="hidden truncate text-xs text-[var(--hp-text-muted)] sm:inline">
              · {activePath === "/admin/updates" ? "在线更新中心" : "全站运营与风控控制台"}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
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

      <nav
        aria-label="后台移动导航"
        className="border-b border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-4 py-2 lg:hidden"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
          <Link
            href="/admin"
            className={cn(
              "shrink-0 rounded-[var(--hp-radius-sm)] px-2.5 py-1 font-medium no-underline",
              activePath === "/admin"
                ? "bg-[var(--hp-primary)] text-[var(--hp-primary-fg)]"
                : "border border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-muted)]"
            )}
          >
            治理总览
          </Link>
          <Link
            href="/admin#admin-merchant-applications"
            className="shrink-0 rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1 text-[var(--hp-text-muted)] no-underline"
          >
            商家审核
          </Link>
          <Link
            href="/admin#admin-email-allowlist"
            className="shrink-0 rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1 text-[var(--hp-text-muted)] no-underline"
          >
            邮箱白名单
          </Link>
          <Link
            href="/admin#admin-trade-governance"
            className="shrink-0 rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1 text-[var(--hp-text-muted)] no-underline"
          >
            交易治理
          </Link>
          <Link
            href="/admin/updates"
            className={cn(
              "shrink-0 rounded-[var(--hp-radius-sm)] px-2.5 py-1 font-medium no-underline",
              activePath === "/admin/updates"
                ? "bg-[var(--hp-primary)] text-[var(--hp-primary-fg)]"
                : "border border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-muted)]"
            )}
          >
            系统更新中心
          </Link>
        </div>
      </nav>

      <div className="mx-auto flex w-full max-w-[1360px] gap-5 px-4 py-5">
        {sidebarOpen ? (
          <aside aria-label="管理后台侧边栏" className="hidden w-56 shrink-0 lg:block">
            <div className="sticky top-16 space-y-4 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3 text-xs">
              {ADMIN_NAV_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1">
                  <div className="px-2 text-[11px] font-semibold text-[var(--hp-text-subtle)]">
                    {group.title}
                  </div>
                  <ul className="space-y-0.5">
                    {group.items.map((item) => {
                      const isUpdatesLink = item.href === "/admin/updates";
                      const isActive = isUpdatesLink
                        ? activePath === "/admin/updates"
                        : activePath === "/admin" && item.href === "/admin#admin-overview";
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            className={cn(
                              "flex items-center justify-between rounded-[var(--hp-radius-sm)] px-2 py-1.5 transition-colors no-underline",
                              isActive
                                ? "bg-[var(--hp-accent-soft)] font-semibold text-[var(--hp-accent)]"
                                : "text-[var(--hp-text-muted)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                            )}
                          >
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
