import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { buttonVariants, TimeZoneProvider } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicSessionUser } from "@/modules/identity";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { SiteBrandMark } from "./SiteBrandMark";
import { SiteFooter } from "./SiteFooter";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

export interface DocsShellProps {
  viewer?: PublicSessionUser | null;
  section?: "legal" | "help" | "about" | "ruling";
  children: ReactNode;
}

/**
 * 独立文档站布局（DocsShell）：
 * 专为 /legal/*、/help、/about、/ruling 设计——无社区搜索框与论坛分类横条，
 * 顶栏、主内容与页脚严格统一 max-w-6xl 等宽对齐。
 */
export async function DocsShell({
  viewer = null,
  section = "legal",
  children,
}: DocsShellProps) {
  const { settings, branding } = await safeGetPublicSiteConfig();

  const navLinks = [
    { key: "help", label: "帮助中心", href: "/help" },
    { key: "legal", label: "法律与规则", href: "/legal" },
    { key: "ruling", label: "处罚公示", href: "/ruling" },
    { key: "about", label: "关于平台", href: "/about" },
  ] as const;

  return (
    <TimeZoneProvider timeZone={viewer?.timeZone}>
    <div className="flex min-h-screen flex-col bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <header className="sticky top-0 z-30 border-b border-[var(--hp-border)] bg-[var(--hp-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <Link
              href="/"
              className="inline-flex shrink-0 items-center gap-2 text-sm font-bold tracking-tight text-[var(--hp-text-primary)] no-underline sm:text-base"
            >
              <SiteBrandMark
                branding={branding}
                siteName={settings.siteName}
                size={26}
                labelClassName="text-sm sm:text-base"
              />
            </Link>

            <span className="hidden h-4 w-px bg-[var(--hp-border)] sm:inline-block" aria-hidden="true" />

            <nav aria-label="文档中心导航" className="hidden items-center gap-1 sm:flex">
              {navLinks.map((item) => {
                const active = item.key === section;
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    className={cn(
                      "rounded-[var(--hp-radius-md)] px-2.5 py-1.5 text-xs no-underline transition-colors",
                      active
                        ? "bg-[var(--hp-accent-soft)] font-semibold text-[var(--hp-accent-fg)]"
                        : "font-medium text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "whitespace-nowrap")}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>返回社区</span>
            </Link>
            {viewer ? (
              <UserMenu
                username={viewer.username}
                trustLevel={viewer.trustLevel}
                role={viewer.role}
                avatarUrl={viewer.avatarUrl}
              />
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-6">{children}</main>

      <SiteFooter variant="compact" branding={branding} settings={settings} maxWidthClass="max-w-6xl" />
    </div>
    </TimeZoneProvider>
  );
}
