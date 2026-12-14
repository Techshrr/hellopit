import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { TradeIntentsWorkspace } from "@/components/marketplace/TradeIntentsWorkspace";
import { listMyTradeIntents } from "@/modules/marketplace";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `交易意向工作台 — ${zhCN.site.name}`,
};

export default async function TradeIntentsPage(props: {
  searchParams: Promise<{ focus?: string | string[] }>;
}) {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const search = await props.searchParams;
  const focus = Array.isArray(search.focus) ? search.focus[0] : search.focus;

  const db = getDb();
  const [tabs, nodes, items] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listMyTradeIntents(db, access.auth.accountId, { scope: "all" }),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            交易意向工作台（Trade Intents）
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            覆盖 sell / service / buy 主题意向的发起、撤回、拒绝与接受原子建单；仅显示个人及有权管理（Owner / Trade Manager）的企业商家意向。
          </p>
        </header>

        <TradeIntentsWorkspace initialItems={items} focusPublicId={focus} />
      </section>
    </SiteShell>
  );
}
