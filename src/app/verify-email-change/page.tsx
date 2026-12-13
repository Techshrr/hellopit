import type { Metadata } from "next";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { VerifyEmailChangePanel } from "@/components/auth/VerifyEmailChangePanel";
import { SiteShell } from "@/components/layout/SiteShell";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `确认更换绑定邮箱 — ${zhCN.site.name}`,
};

export default async function VerifyEmailChangePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const token = rawToken?.trim() || undefined;

  const db = getDb();
  const [tabs, nodes, viewer] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getVerifiedPublicViewer(),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer}>
      <section className="mx-auto max-w-md rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="mb-4 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            确认更换绑定邮箱
          </h1>
        </header>
        <VerifyEmailChangePanel token={token} />
      </section>
    </SiteShell>
  );
}
