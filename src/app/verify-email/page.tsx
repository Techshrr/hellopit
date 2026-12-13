import type { Metadata } from "next";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { VerifyEmailPanel } from "@/components/auth/VerifyEmailPanel";
import { SiteShell } from "@/components/layout/SiteShell";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.verifyTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.verifyDesc,
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const token = rawToken?.trim() || undefined;

  const db = getDb();
  const [tabs, nodes, access] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
  ]);

  const publicViewer = access.state === "verified" ? access.auth.user : null;

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={publicViewer}>
      <section className="mx-auto max-w-md rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="mb-4 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {zhCN.auth.verifyTitle}
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {zhCN.auth.verifyDesc}
          </p>
        </header>
        <VerifyEmailPanel token={token} viewerState={access.state} />
      </section>
    </SiteShell>
  );
}
