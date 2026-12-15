import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { NewMerchantClient } from "@/components/merchant/NewMerchantClient";
import { listMyMerchants } from "@/modules/merchant";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import {
  formatMerchantOperatingStatus,
  formatMerchantRole,
  formatMerchantType,
} from "@/shared/copy/labels";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `商家入驻创建 — ${zhCN.site.name}`,
};

export default async function NewMerchantPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const db = getDb();
  const [tabs, nodes, myMerchants] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listMyMerchants(db, access.auth.accountId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-5">
        <header className="border-b border-[var(--hp-border-soft)] pb-3">
          <h1 className="text-base font-semibold text-[var(--hp-text)]">
            商家入驻与主体创建
          </h1>
          <p className="mt-1 text-xs text-[var(--hp-text-muted)]">
            个人商家严格 1:1 绑定自然人身份（唯一性核验防重），企业商家支持所有者、交易管理员与资料编辑三层最小权限；商家认证与账户信任等级（Trust Level）相互独立。
          </p>
        </header>

        <NewMerchantClient />

        {myMerchants.length > 0 ? (
          <div className="border-t border-[var(--hp-border-soft)] pt-3 text-xs">
            <h2 className="font-semibold text-[var(--hp-text)]">我关联的商家</h2>
            <ul className="mt-2 space-y-1.5">
              {myMerchants.map((m) => (
                <li key={m.publicId}>
                  <a
                    href={`/merchants/${encodeURIComponent(m.slug)}/manage`}
                    className="text-[var(--hp-text)] hover:text-[var(--hp-accent)]"
                  >
                    {m.displayName}（{formatMerchantType(m.merchantType)} ·{" "}
                    {formatMerchantOperatingStatus(m.operatingStatus)} ·{" "}
                    {m.viewerRole ? formatMerchantRole(m.viewerRole) : "待加入"}）
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </SiteShell>
  );
}
