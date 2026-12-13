import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { NotificationCenterClient } from "@/components/notification/NotificationCenterClient";
import { listNotifications } from "@/modules/notification";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `通知中心 — ${zhCN.site.name}`,
};

export default async function NotificationsPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const db = getDb();
  const [tabs, nodes, notificationData] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listNotifications(db, access.auth.accountId, { limit: 50 }),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            通知中心
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            支持 @提及、主题与关注新回复及同对象赞同聚合，断开重连后自动补齐遗漏。
          </p>
        </header>

        <NotificationCenterClient
          initialItems={notificationData.items}
          initialUnreadCount={notificationData.unreadCount}
        />
      </section>
    </SiteShell>
  );
}
