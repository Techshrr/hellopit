import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { EmailPreferencesClient } from "@/components/notification/EmailPreferencesClient";
import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/design-system";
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
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle as="h1" className="text-base">邮件通知偏好中心</CardTitle>
            <CardDescription>
              按分类自主管理可选邮件通知；关闭邮件通知不会影响站内通知列表与实时推送。
            </CardDescription>
          </div>
          <Link href="/settings" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
            返回账户设置
          </Link>
        </CardHeader>
        <CardContent>
          <EmailPreferencesClient initial={preferences} />
        </CardContent>
      </Card>
    </SiteShell>
  );
}
