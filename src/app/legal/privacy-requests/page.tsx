import type { Metadata } from "next";
import Link from "next/link";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { PrivacyRequestsClient } from "@/components/legal/PrivacyRequestsClient";
import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/design-system";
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
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle as="h1" className="text-base">隐私权利请求与个人数据导出中心</CardTitle>
            <CardDescription>
              支持访问、脱敏导出、更正、删除/注销与申诉；严禁向非白名单域名外发自动邮件。
            </CardDescription>
          </div>
          <Link href="/legal" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
            ← 返回法律政策中心
          </Link>
        </CardHeader>

        <CardContent>
          <PrivacyRequestsClient
            isAuthenticated={isVerifiedViewer}
            initialRequests={initialRequests}
            initialVerifyToken={verifyToken ?? null}
          />
        </CardContent>
      </Card>
    </SiteShell>
  );
}
