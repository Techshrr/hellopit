import type { Metadata } from "next";
import Link from "next/link";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { PrivacyRequestsClient } from "@/components/legal/PrivacyRequestsClient";
import { listMyPrivacyRequests } from "@/modules/legal";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `隐私权利与数据导出中心 — ${zhCN.site.name}`,
};

export default async function PrivacyRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ verifyToken?: string }>;
}) {
  const { verifyToken } = await searchParams;
  const db = getDb();
  const [tabs, nodes, access] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
  ]);

  const isVerifiedViewer = access.state === "verified";
  const initialRequests = isVerifiedViewer
    ? await listMyPrivacyRequests(db, access.auth.accountId)
    : [];

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={isVerifiedViewer ? access.auth.user : null}
    >
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <div>
            <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              隐私权利请求与个人数据导出中心
            </h1>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              支持访问、脱敏导出、更正、删除/注销与申诉；严禁向非白名单域名外发自动邮件。
            </p>
          </div>
          <Link
            href="/legal"
            className="text-xs text-neutral-600 hover:underline dark:text-neutral-300"
          >
            ← 返回法律政策中心
          </Link>
        </header>

        <PrivacyRequestsClient
          isAuthenticated={isVerifiedViewer}
          initialRequests={initialRequests}
          initialVerifyToken={verifyToken ?? null}
        />
      </section>
    </SiteShell>
  );
}
