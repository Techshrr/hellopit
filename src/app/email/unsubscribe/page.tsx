import type { Metadata } from "next";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { EmailUnsubscribeClient } from "@/components/notification/EmailUnsubscribeClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { inspectUnsubscribeTokenReadOnly, NotificationError } from "@/modules/notification";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `邮件退订确认 — ${zhCN.site.name}`,
};

export default async function EmailUnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const rawToken = params.token ?? "";
  const db = getDb();

  const [tabs, nodes, access] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
  ]);

  let valid = false;
  let category: Awaited<ReturnType<typeof inspectUnsubscribeTokenReadOnly>>["category"] | undefined;
  let alreadyUnsubscribed = false;
  let errorMessage: string | undefined;

  try {
    const info = await inspectUnsubscribeTokenReadOnly(db, rawToken);
    valid = true;
    category = info.category;
    alreadyUnsubscribed = info.alreadyUnsubscribed;
  } catch (err) {
    errorMessage =
      err instanceof NotificationError
        ? err.message
        : "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置";
  }

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
    >
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-base">邮件通知退订确认</CardTitle>
          <CardDescription>免登录单向安全退订通道。</CardDescription>
        </CardHeader>
        <CardContent>
          <EmailUnsubscribeClient
            token={rawToken}
            valid={valid}
            category={category}
            alreadyUnsubscribed={alreadyUnsubscribed}
            errorMessage={errorMessage}
          />
        </CardContent>
      </Card>
    </SiteShell>
  );
}
