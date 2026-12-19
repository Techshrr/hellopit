import Link from "next/link";
import type { ReactNode } from "react";
import { Plus, Search } from "lucide-react";
import { NotificationBell } from "@/components/notification/NotificationBell";
import { buttonVariants, Input } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicSessionUser } from "@/modules/identity";
import type { PublicSiteBranding, SiteBasicSettings } from "@/shared/branding";
import { SiteBrandMark } from "./SiteBrandMark";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

export interface AppHeaderProps {
  viewer?: PublicSessionUser | null;
  branding?: PublicSiteBranding | null;
  settings: SiteBasicSettings;
  maxWidthClass?: string;
  showSearch?: boolean;
  mobileNavTrigger?: ReactNode;
  centerNav?: ReactNode;
}

/**
 * 全站单行极简顶栏（高度 h-14），确保与下方主容器使用严格对齐的 maxWidthClass。
 */
export function AppHeader({
  viewer = null,
  branding,
  settings,
  maxWidthClass = "max-w-6xl",
  showSearch = true,
  mobileNavTrigger,
  centerNav,
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--hp-border)] bg-[var(--hp-surface)]/95 backdrop-blur-sm">
      <div
        className={cn(
          "mx-auto flex h-14 items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6",
          maxWidthClass
        )}
      >
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3.5">
          {mobileNavTrigger}

          <Link
            href="/"
            aria-label={settings.siteName}
            className="inline-flex shrink-0 items-center gap-2 text-sm font-bold tracking-tight text-[var(--hp-text-primary)] no-underline sm:text-base"
          >
            <SiteBrandMark
              branding={branding}
              siteName={settings.siteName}
              size={26}
              labelClassName={cn(
                "text-sm sm:text-base",
                viewer ? "hidden min-[440px]:inline" : undefined
              )}
            />
          </Link>

          {centerNav}
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 sm:gap-2.5">
          {showSearch ? (
            <>
              <form action="/search" method="GET" className="hidden w-full max-w-xs md:block">
                <Input
                  type="search"
                  name="q"
                  size="sm"
                  data-shortcut-search
                  leadingIcon={<Search className="h-3.5 w-3.5" aria-hidden="true" />}
                  placeholder="搜索帖子、版块或商家"
                  aria-label="搜索帖子、版块或商家"
                />
              </form>
              <Link
                href="/search"
                aria-label="站内搜索"
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "h-10 w-10 px-0 md:hidden"
                )}
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </Link>
            </>
          ) : null}

          <ThemeToggle />

          {viewer ? (
            <>
              <NotificationBell />
              <Link
                href="/new"
                className={cn(
                  buttonVariants({ variant: "primary", size: "sm" }),
                  "h-10 whitespace-nowrap px-2.5 md:h-8 sm:px-3"
                )}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sm:hidden">发帖</span>
                <span className="hidden sm:inline">发布新帖</span>
              </Link>
              <UserMenu
                username={viewer.username}
                trustLevel={viewer.trustLevel}
                role={viewer.role}
                avatarUrl={viewer.avatarUrl}
              />
            </>
          ) : (
            <>
              <Link
                href="/login"
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "whitespace-nowrap")}
              >
                登录
              </Link>
              <Link
                href="/register"
                className={cn(
                  buttonVariants({ variant: "primary", size: "sm" }),
                  "whitespace-nowrap"
                )}
              >
                注册
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
