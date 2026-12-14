import Link from "next/link";
import type { Metadata } from "next";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { listPublicLegalDocuments } from "@/modules/legal";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `法律政策与合规中心 — ${zhCN.site.name}`,
};

export default async function LegalIndexPage() {
  const db = getDb();
  const [tabs, nodes, access, locale] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
    getServerLocale(),
  ]);

  const documents = await listPublicLegalDocuments(db, {
    locale,
    accountId: access.state === "verified" ? access.auth.accountId : null,
  });

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
    >
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <div>
            <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              HelloPit 法律政策与规则中心
            </h1>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              全部政策采用不可变版本号与内容哈希发布；工程模板占位内容将由执业法务审定后正式发布。
            </p>
          </div>
          <Link
            href="/legal/privacy-requests"
            className="rounded border border-neutral-300 px-3 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            隐私权利请求与数据导出入口
          </Link>
        </header>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
          {documents.map((doc) => (
            <div
              key={doc.slug}
              className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
            >
              <div>
                <Link
                  href={`/legal/${doc.slug}`}
                  className="font-medium text-neutral-900 hover:underline dark:text-neutral-100"
                >
                  {doc.activeVersion?.title ?? doc.defaultTitleZhCn}
                </Link>
                <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  当前版本：{doc.activeVersion?.version ?? "未发布"} · 范围：{doc.requiredAtScope}
                  {doc.activeVersion?.isMajorRevision ? " · 重大修订" : ""}
                </div>
              </div>
              <Link
                href={`/legal/${doc.slug}`}
                className="rounded border border-neutral-300 px-3 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                阅读全文
              </Link>
            </div>
          ))}
        </div>
      </section>
    </SiteShell>
  );
}
