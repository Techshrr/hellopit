import type { ReactNode } from "react";
import { MobileNavigation, TimeZoneProvider } from "@/components/ui";
import type { PublicSessionUser } from "@/modules/identity";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { AppHeader } from "./AppHeader";
import { SiteFooter } from "./SiteFooter";

export interface ProfileShellProps {
  viewer?: PublicSessionUser | null;
  children: ReactNode;
}

/**
 * 公开空间壳层（ProfileShell）：
 * 服务 /u/[username] 与 /merchants/[slug]，采用与顶栏等宽对齐的通栏名片+标签页空间。
 */
export async function ProfileShell({ viewer = null, children }: ProfileShellProps) {
  const { settings, branding } = await safeGetPublicSiteConfig();

  const mobileLinks = [
    { key: "home", label: "社区首页", href: "/" },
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
        maxWidthClass="max-w-5xl"
        mobileNavTrigger={<MobileNavigation title={settings.shortName} links={mobileLinks} />}
      />

      <main className="mx-auto w-full max-w-5xl flex-1 px-3 py-6 sm:px-6">{children}</main>

      <SiteFooter variant="compact" branding={branding} settings={settings} maxWidthClass="max-w-5xl" />
    </div>
    </TimeZoneProvider>
  );
}
