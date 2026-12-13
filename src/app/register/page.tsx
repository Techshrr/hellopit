import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { SiteShell } from "@/components/layout/SiteShell";
import { getRegistrationPolicy } from "@/modules/identity";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.registerTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.registerDesc,
};

export default async function RegisterPage() {
  const db = getDb();
  const env = getEnv();
  const [tabs, nodes, registrationPolicy] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getRegistrationPolicy(db),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes}>
      <section className="mx-auto max-w-md rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="mb-4 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {zhCN.auth.registerTitle}
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {zhCN.auth.registerDesc}
          </p>
        </header>
        <RegisterForm
          turnstileMode={env.TURNSTILE_MODE}
          turnstileSiteKey={env.TURNSTILE_SITE_KEY}
          registrationMode={registrationPolicy.mode}
        />
      </section>
    </SiteShell>
  );
}
