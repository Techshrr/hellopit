import Link from "next/link";
import type { ReactNode } from "react";
import { WorkspaceShell, type WorkspaceNavItem } from "@/components/layout/WorkspaceShell";
import type { PublicSessionUser } from "@/modules/identity";

export interface MerchantWorkspaceShellProps {
  viewer: PublicSessionUser;
  activeKey: "new" | "manage";
  merchantSlug?: string;
  merchantName?: string;
  children: ReactNode;
}

/**
 * 商家入驻与主体管理工作台壳层（基于 WorkspaceShell）。
 */
export async function MerchantWorkspaceShell({
  viewer,
  activeKey,
  merchantSlug,
  merchantName,
  children,
}: MerchantWorkspaceShellProps) {
  const navItems: WorkspaceNavItem[] = [
    { key: "new", label: "商家入驻创建", href: "/merchants/new" },
    ...(merchantSlug
      ? [
          {
            key: "manage",
            label: merchantName ? `管理：${merchantName}` : "当前商家管理",
            href: `/merchants/${encodeURIComponent(merchantSlug)}/manage`,
          },
        ]
      : []),
    { key: "trades", label: "交易意向工作台", href: "/trade-intents" },
    { key: "transactions", label: "我的交易记录", href: "/transactions" },
  ];

  return (
    <WorkspaceShell
      viewer={viewer}
      title="商家工作台"
      subtitle="创建认证商家主页、提交主体材料并配置协作成员与交易资格。"
      navItems={navItems}
      activeKey={activeKey}
      navFooter={
        <div className="space-y-1.5 border-t border-[var(--hp-divider)] pt-3 text-xs">
          {merchantSlug ? (
            <Link
              href={`/merchants/${encodeURIComponent(merchantSlug)}`}
              className="block rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-secondary)] no-underline transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
            >
              查看公开商家主页
            </Link>
          ) : null}
          <Link
            href="/center"
            className="block rounded-[var(--hp-radius-md)] px-3 py-1.5 text-[var(--hp-text-secondary)] no-underline transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          >
            返回个人中心
          </Link>
        </div>
      }
    >
      {children}
    </WorkspaceShell>
  );
}
