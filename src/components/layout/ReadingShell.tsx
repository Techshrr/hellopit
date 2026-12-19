import type { ReactNode } from "react";
import { MobileNavigation, Sidebar, TimeZoneProvider } from "@/components/ui";
import type { PublicSessionUser } from "@/modules/identity";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { AppHeader } from "./AppHeader";
import { SiteFooter } from "./SiteFooter";

export interface ReadingShellProps {
  viewer?: PublicSessionUser | null;
  contextSidebar?: ReactNode;
  children: ReactNode;
}

/**
 * 帖子阅读沉浸壳层（ReadingShell）：
 * 专注于单帖正文与线性楼层讨论，右侧仅保留本帖版块/作者上下文，不夹杂全站分类与热议噪音。
 */
export async function ReadingShell({
  viewer = null,
  contextSidebar,
  children,
}: ReadingShellProps) {
  const { settings, branding } = await safeGetPublicSiteConfig();

  const mobileLinks = [
    { key: "home", label: "返回社区首页", href: "/" },
    { key: "merchants", label: "商家入驻", href: "/merchants/new" },
    { key: "help", label: "帮助中心", href: "/help" },
  ];

  return (
    <TimeZoneProvider timeZone={viewer?.timeZone}>
    <div className="flex min-h-screen flex-col bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <AppHeader
        viewer={viewer}
        branding={branding}
        settings={settings}
        maxWidthClass="max-w-6xl"
        mobileNavTrigger={<MobileNavigation title={settings.shortName} links={mobileLinks} />}
      />

      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-6 px-3 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_272px]">
        <main className="min-w-0 space-y-4">{children}</main>
        {contextSidebar ? (
          <Sidebar className="min-w-0 space-y-4">{contextSidebar}</Sidebar>
        ) : null}
      </div>

      <SiteFooter variant="compact" branding={branding} settings={settings} maxWidthClass="max-w-6xl" />
    </div>
    </TimeZoneProvider>
  );
}
