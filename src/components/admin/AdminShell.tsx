"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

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
  badge?: string;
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

  return (
    <div className="min-h-screen bg-[var(--hp-bg)] text-[var(--hp-text)]">
      {/* 独立管理后台顶栏 */}
      <header className="sticky top-0 z-30 border-b border-[var(--hp-border)] bg-[var(--hp-surface)]">
        <div className="mx-auto flex h-12 max-w-[1360px] items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="切换后台导航栏"
              className="hp-btn hp-btn-secondary hp-btn-sm hidden lg:inline-flex"
            >
              {sidebarOpen ? "收起菜单" : "展开菜单"}
            </button>
            <Link
              href="/admin"
              className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-bold tracking-tight text-[var(--hp-text)]"
            >
              <span>HelloPit</span>
              <span className="shrink-0 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                管理后台
              </span>
            </Link>
            <span className="hidden truncate text-xs text-[var(--hp-text-muted)] sm:inline">
              · {activePath === "/admin/updates" ? "在线更新中心" : "全站运营与风控控制台"}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden text-xs text-[var(--hp-text-muted)] md:inline">
              管理员：@{viewer.username}
            </span>
            <ThemeToggle />
            <Link href="/" className="hp-btn hp-btn-secondary hp-btn-sm whitespace-nowrap">
              <span className="sm:hidden">前台</span>
              <span className="hidden sm:inline">返回前台社区</span>
            </Link>
            <button
              type="button"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
              className="hp-btn hp-btn-danger hp-btn-sm whitespace-nowrap disabled:opacity-50"
            >
              {loggingOut ? "退出中…" : (
                <>
                  <span className="sm:hidden">退出</span>
                  <span className="hidden sm:inline">退出登录</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* 移动端快捷横向导航 */}
      <nav
        aria-label="后台移动导航"
        className="border-b border-[var(--hp-border)] bg-[var(--hp-surface-subtle)] px-4 py-2 lg:hidden"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
          <Link
            href="/admin"
            className={`shrink-0 rounded px-2.5 py-1 font-medium ${
              activePath === "/admin"
                ? "bg-[var(--hp-accent)] text-white"
                : "border border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-muted)]"
            }`}
          >
            治理总览
          </Link>
          <Link
            href="/admin#admin-merchant-applications"
            className="shrink-0 rounded border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1 text-[var(--hp-text-muted)]"
          >
            商家审核
          </Link>
          <Link
            href="/admin#admin-email-allowlist"
            className="shrink-0 rounded border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1 text-[var(--hp-text-muted)]"
          >
            邮箱白名单
          </Link>
          <Link
            href="/admin#admin-trade-governance"
            className="shrink-0 rounded border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1 text-[var(--hp-text-muted)]"
          >
            交易治理
          </Link>
          <Link
            href="/admin/updates"
            className={`shrink-0 rounded px-2.5 py-1 font-medium ${
              activePath === "/admin/updates"
                ? "bg-[var(--hp-accent)] text-white"
                : "border border-[var(--hp-border)] bg-[var(--hp-surface)] text-[var(--hp-text-muted)]"
            }`}
          >
            系统更新中心
          </Link>
        </div>
      </nav>

      {/* 独立后台两栏容器（左导航 + 右工作区） */}
      <div className="mx-auto flex w-full max-w-[1360px] gap-5 px-4 py-5">
        {sidebarOpen ? (
          <aside
            aria-label="管理后台侧边栏"
            className="hidden w-56 shrink-0 lg:block"
          >
            <div className="sticky top-16 space-y-4 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3 text-xs">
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
                            className={`flex items-center justify-between rounded px-2 py-1.5 transition-colors ${
                              isActive
                                ? "bg-[var(--hp-accent-soft)] font-semibold text-[var(--hp-accent)]"
                                : "text-[var(--hp-text-muted)] hover:bg-[var(--hp-surface-subtle)] hover:text-[var(--hp-text)]"
                            }`}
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
