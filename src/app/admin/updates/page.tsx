import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminUpdatesClient } from "@/components/admin/AdminUpdatesClient";
import { SiteShell } from "@/components/layout/SiteShell";
import { Alert, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/design-system";
import { getIdentityDeps, isSessionReauthenticated } from "@/modules/identity";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { getUpdateOverview, getUpdaterDeps } from "@/modules/updater";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `系统更新中心 — ${zhCN.site.name}`,
};

export default async function AdminUpdatesPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/admin/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  if (access.auth.user.role !== "admin") {
    const db = getDb();
    const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);
    return (
      <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
        <Alert variant="error" className="text-xs">
          403 无权访问系统更新中心（仅授权管理员可操作）。
        </Alert>
      </SiteShell>
    );
  }

  const [overview, reauthenticated, siteConfig] = await Promise.all([
    getUpdateOverview(getUpdaterDeps().db),
    isSessionReauthenticated(getIdentityDeps(), access.auth.sessionPublicId),
    safeGetPublicSiteConfig(),
  ]);

  return (
    <AdminShell
      viewer={access.auth.user}
      activePath="/admin/updates"
      branding={siteConfig.branding}
      siteSettings={siteConfig.settings}
    >
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle as="h1" className="text-base">HelloPit 在线更新与维护中心</CardTitle>
            <CardDescription>
              Ed25519 签名清单验签 · SHA-256 制品校验 · 自动备份与两阶段迁移 · 进程隔离原子切换与失败自动回滚。
            </CardDescription>
          </div>
          <Link href="/admin?section=overview" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
            ← 返回运营概览
          </Link>
        </CardHeader>

        <CardContent>
          <AdminUpdatesClient
            initialOverview={overview}
            initialReauthenticated={reauthenticated}
          />
        </CardContent>
      </Card>
    </AdminShell>
  );
}
