import Link from "next/link";
import type { ReactNode } from "react";
import { WorkspaceShell, type WorkspaceNavItem } from "@/components/layout/WorkspaceShell";
import type { PublicSessionUser } from "@/modules/identity";

export type TradeWorkspaceKey = "intents" | "transactions" | "reports" | "notifications";

const TRADE_NAV_ITEMS: WorkspaceNavItem[] = [
  { key: "intents", label: "交易意向", href: "/trade-intents" },
  { key: "transactions", label: "交易记录", href: "/transactions" },
  { key: "reports", label: "我的举报", href: "/moderation/my-reports" },
  { key: "notifications", label: "消息通知", href: "/notifications" },
];

export interface TradeWorkspaceShellProps {
  viewer: PublicSessionUser;
  activeKey: TradeWorkspaceKey;
  title?: string;
  subtitle?: string;
  children: ReactNode;
}

/**
 * 轻量交易与协作事务工作台壳层（基于 WorkspaceShell）。
 */
export async function TradeWorkspaceShell({
  viewer,
  activeKey,
  title = "交易协作台",
  subtitle = "管理我参与或有权负责的交易意向、记录进度与举报申诉。",
  children,
}: TradeWorkspaceShellProps) {
  return (
    <WorkspaceShell
      viewer={viewer}
      title={title}
      subtitle={subtitle}
      navItems={TRADE_NAV_ITEMS}
      activeKey={activeKey}
      navFooter={
        <div className="space-y-1.5 border-t border-[var(--hp-divider)] pt-3 text-xs">
          <Link
            href="/center?tab=trades"
            className="block rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-secondary)] no-underline transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          >
            返回个人中心
          </Link>
          <Link
            href="/merchants/new"
            className="block rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-secondary)] no-underline transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          >
            商家中心与入驻
          </Link>
        </div>
      }
    >
      {children}
    </WorkspaceShell>
  );
}
