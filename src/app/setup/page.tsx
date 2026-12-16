import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SetupWizardClient } from "@/components/auth/SetupWizardClient";
import { SiteShell } from "@/components/layout/SiteShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { getIdentityDeps, getSystemInitializationStatus } from "@/modules/identity";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `系统首次初始化向导 — ${zhCN.site.name}`,
};

export default async function SetupPage() {
  const deps = getIdentityDeps();
  const status = await getSystemInitializationStatus(deps.db, deps.clock);
  if (status.initialized) {
    redirect("/login");
  }

  const db = getDb();
  const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);

  return (
    <SiteShell tabs={tabs} nodes={nodes}>
      <Card variant="elevated" className="mx-auto max-w-lg">
        <CardHeader className="border-b border-[var(--hp-divider)] pb-3">
          <CardTitle as="h1" className="text-base">
            HelloPit 系统首次安装与 Super Admin 初始化
          </CardTitle>
          <CardDescription>
            使用一次性初始化凭证创建首位超级管理员，随后登录后台完成中央邮箱域名白名单配置。
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <SetupWizardClient hasPendingSetupToken={status.hasPendingSetupToken} />
        </CardContent>
      </Card>
    </SiteShell>
  );
}
