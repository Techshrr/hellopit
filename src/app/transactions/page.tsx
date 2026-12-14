import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { listMyTradeTransactions } from "@/modules/marketplace";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `我的轻量交易记录 — ${zhCN.site.name}`,
};

export default async function TransactionsListPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const db = getDb();
  const [tabs, nodes, items] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listMyTradeTransactions(db, access.auth.accountId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <div>
            <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              我的轻量交易记录（Trade Transactions）
            </h1>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              仅双方参与主体及企业 Owner / Trade Manager 可查阅；Completed 仅代表双方确认完成，平台不提供担保。
            </p>
          </div>
          <Link
            href="/trade-intents"
            className="rounded border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
          >
            管理交易意向
          </Link>
        </header>

        {items.length === 0 ? (
          <p className="rounded border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
            暂无正式交易记录。
          </p>
        ) : (
          <ul className="space-y-3 text-xs">
            {items.map((tx) => (
              <li
                key={tx.publicId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-200 p-3 dark:border-neutral-800"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-neutral-500">#{tx.publicId}</span>
                    <Link
                      href={`/transactions/${encodeURIComponent(tx.publicId)}`}
                      className="font-semibold text-neutral-900 hover:underline dark:text-neutral-100"
                    >
                      {tx.topicTitle}
                    </Link>
                  </div>
                  <div className="text-neutral-600 dark:text-neutral-300">
                    {`买方：${tx.buyer.displayName} · 卖方：${tx.seller.displayName} · 我的身份：${tx.viewerRole === "buyer" ? "买方" : "卖方"}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-neutral-100 px-2 py-0.5 font-medium dark:bg-neutral-800">
                    {tx.status}
                  </span>
                  <Link
                    href={`/transactions/${encodeURIComponent(tx.publicId)}`}
                    className="rounded bg-neutral-900 px-2.5 py-1 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  >
                    进入工作台
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </SiteShell>
  );
}
