import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/LoginForm";
import { SiteShell } from "@/components/layout/SiteShell";
import { getIdentityDeps, getSystemInitializationStatus } from "@/modules/identity";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.loginTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.loginDesc,
};

export default async function LoginPage() {
  const db = getDb();
  const deps = getIdentityDeps();
  const [tabs, nodes, initStatus] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getSystemInitializationStatus(deps.db, deps.clock),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes}>
      <section className="mx-auto max-w-md rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="mb-4 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {zhCN.auth.loginTitle}
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {zhCN.auth.loginDesc}
          </p>
        </header>
        <LoginForm systemInitialized={initStatus.initialized} />
      </section>
    </SiteShell>
  );
}
