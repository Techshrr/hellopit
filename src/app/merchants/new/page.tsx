import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { NewMerchantClient } from "@/components/merchant/NewMerchantClient";
import { listMyMerchants } from "@/modules/merchant";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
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
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            商家入驻与主体创建（V2-T09）
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            个人商家严格 1:1 绑定自然人（HMAC 防重），企业商家支持 Owner / Trade Manager / Editor 三层最小权限；商家认证与账户 Trust Level 完全独立。
          </p>
        </header>

        <NewMerchantClient />

        {myMerchants.length > 0 ? (
          <div className="border-t border-neutral-100 pt-3 text-xs dark:border-neutral-800">
            <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">我关联的商家</h2>
            <ul className="mt-2 space-y-1">
              {myMerchants.map((m) => (
                <li key={m.publicId}>
                  <a
                    href={`/merchants/${encodeURIComponent(m.slug)}/manage`}
                    className="text-neutral-700 hover:underline dark:text-neutral-300"
                  >
                    {m.displayName}（{m.merchantType} · {m.operatingStatus} · {m.viewerRole}）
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
