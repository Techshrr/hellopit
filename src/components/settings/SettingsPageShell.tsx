import Link from "next/link";
import type { ReactNode } from "react";
import { WorkspaceShell, type WorkspaceNavItem } from "@/components/layout/WorkspaceShell";
import type { PublicSessionUser } from "@/modules/identity";

export type SettingsNavKey =
  | "profile"
  | "security"
  | "connections"
  | "sessions"
  | "notifications"
  | "region"
  | "privacy"
  | "delete-account";

const SETTINGS_NAV_ITEMS: WorkspaceNavItem[] = [
  { key: "profile", label: "个人资料", href: "/settings/profile" },
  { key: "security", label: "账号与安全", href: "/settings/security" },
  { key: "connections", label: "登录方式", href: "/settings/connections" },
  { key: "sessions", label: "登录设备", href: "/settings/sessions" },
  { key: "notifications", label: "通知设置", href: "/settings/notifications" },
  { key: "region", label: "地区与时间", href: "/settings/region" },
  { key: "privacy", label: "隐私与数据", href: "/settings/privacy" },
  { key: "delete-account", label: "注销账号", href: "/settings/delete-account", danger: true },
];

export interface SettingsPageShellProps {
  viewer: PublicSessionUser;
  activeKey: SettingsNavKey;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}

/**
 * 账号设置统一外壳：
 * 将原本堆积在单一长页面的资料、安全、凭据、设备、通知、地区、隐私与注销拆分为 8 个独立分类页，
 * 通过左侧专属工作台导航切换，并与「个人主页」及「个人中心」保持清晰区分。
 */
export async function SettingsPageShell({
  viewer,
  activeKey,
  title,
  description,
  action,
  children,
}: SettingsPageShellProps) {
  return (
    <WorkspaceShell
      viewer={viewer}
      title="账号设置"
      subtitle="管理个人资料、登录安全、设备会话与使用偏好。"
      navItems={SETTINGS_NAV_ITEMS}
      activeKey={activeKey}
      navFooter={
        <div className="space-y-1.5 border-t border-[var(--hp-divider)] pt-3 text-xs">
          <Link
            href={`/u/${encodeURIComponent(viewer.username)}`}
            className="block rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-secondary)] no-underline transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          >
            查看公开个人主页
          </Link>
          <Link
            href="/center"
            className="block rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-secondary)] no-underline transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          >
            前往个人中心
          </Link>
        </div>
      }
    >
      <div className="space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hp-divider)] pb-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[var(--hp-text-primary)]">
              {title}
            </h1>
            <p className="mt-1 text-sm text-[var(--hp-text-muted)]">{description}</p>
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </header>

        {children}
      </div>
    </WorkspaceShell>
  );
}
