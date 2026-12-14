import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { EmailPreferencesClient } from "@/components/notification/EmailPreferencesClient";
import { getOrCreateEmailPreferences } from "@/modules/notification";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `邮件通知偏好 — ${zhCN.site.name}`,
};

export default async function EmailPreferencesPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const db = getDb();
  const [tabs, nodes, preferences] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getOrCreateEmailPreferences(db, access.auth.accountId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <div>
            <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              邮件通知偏好中心
            </h1>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              按分类自主管理可选邮件通知；关闭邮件通知不会影响站内通知列表与实时推送。
            </p>
          </div>
          <Link
            href="/settings"
            className="text-xs text-neutral-600 underline hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
          >
            返回账户设置
          </Link>
        </header>

        <EmailPreferencesClient initial={preferences} />
      </section>
    </SiteShell>
  );
}
