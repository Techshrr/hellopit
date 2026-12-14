import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { getModerationDb, listMyReports } from "@/modules/moderation";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `我的举报进度 — ${zhCN.site.name}`,
};

export default async function MyReportsPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const db = getDb();
  const [tabs, nodes, items] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listMyReports(getModerationDb(), access.auth.accountId, { limit: 100 }),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 text-xs dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <div>
            <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              我的举报记录与受理进度
            </h1>
            <p className="mt-1 text-neutral-500 dark:text-neutral-400">
              仅展示您本人发起举报的公开受理状态与对外处置摘要；平台治理审核不构成现实合同裁判，亦不展示内部审核笔记或他人隐私资料。
            </p>
          </div>
          <Link
            href="/transactions"
            className="rounded border border-neutral-300 px-2.5 py-1 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
          >
            返回交易列表
          </Link>
        </header>

        {items.length === 0 ? (
          <p className="py-4 text-neutral-500">您尚未提交过任何社区或交易异常举报。</p>
        ) : (
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {items.map((item) => (
              <li key={item.publicId} className="space-y-1.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                      #{item.publicId}
                    </span>
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                      {item.reporterVisibleStatusLabel}
                    </span>
                    {item.categoryLabel ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                        {item.categoryLabel}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-neutral-500">
                    {`提交于 ${item.createdAt.slice(0, 16).replace("T", " ")} UTC`}
                  </span>
                </div>

                <div className="text-neutral-600 dark:text-neutral-300">
                  <span className="font-mono">{`${item.targetType}:${item.targetPublicId}`}</span>
                  {item.relatedTopicPublicId ? (
                    <span className="ml-2">
                      关联主题：
                      <Link
                        href={`/t/${encodeURIComponent(item.relatedTopicPublicId)}`}
                        className="text-sky-600 hover:underline dark:text-sky-400"
                      >
                        #{item.relatedTopicPublicId}
                      </Link>
                    </span>
                  ) : null}
                  {item.targetType === "trade_transaction" ? (
                    <span className="ml-2">
                      <Link
                        href={`/transactions/${encodeURIComponent(item.targetPublicId)}`}
                        className="text-sky-600 hover:underline dark:text-sky-400"
                      >
                        查看交易详情
                      </Link>
                    </span>
                  ) : null}
                </div>

                <p className="text-neutral-800 dark:text-neutral-200">{`举报描述：${item.reason}`}</p>
                {item.publicSummary ? (
                  <p className="rounded bg-neutral-50 px-2.5 py-1.5 text-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-200">
                    {`公开进度/处理说明：${item.publicSummary}`}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </SiteShell>
  );
}
