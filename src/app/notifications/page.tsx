import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { TradeWorkspaceShell } from "@/components/layout/TradeWorkspaceShell";
import { NotificationCenterClient } from "@/components/notification/NotificationCenterClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { listNotifications } from "@/modules/notification";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `消息中心 — ${zhCN.site.name}`,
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
  const notificationData = await listNotifications(db, access.auth.accountId, { limit: 50 });

  return (
    <TradeWorkspaceShell viewer={access.auth.user} activeKey="notifications">
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-base">消息中心</CardTitle>
          <CardDescription>
            支持 @提及、帖子与关注新回复及同对象点赞聚合，断开重连后自动补齐遗漏。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <NotificationCenterClient
            initialItems={notificationData.items}
            initialUnreadCount={notificationData.unreadCount}
          />
        </CardContent>
      </Card>
    </TradeWorkspaceShell>
  );
}
