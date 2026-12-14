import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SetupWizardClient } from "@/components/auth/SetupWizardClient";
import { SiteShell } from "@/components/layout/SiteShell";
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
      <section className="mx-auto max-w-lg space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            HelloPit 系统首次安装与 Super Admin 初始化
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            使用一次性初始化凭证创建首位超级管理员，随后登录后台完成中央邮箱域名白名单配置。
          </p>
        </header>
        <SetupWizardClient hasPendingSetupToken={status.hasPendingSetupToken} />
      </section>
    </SiteShell>
  );
}
