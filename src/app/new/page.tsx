import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { TopicComposer } from "@/components/discussion/TopicComposer";
import { SiteShell } from "@/components/layout/SiteShell";
import { listEligibleMerchantsForTradeTopic } from "@/modules/merchant";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `发布新 Topic — ${zhCN.site.name}`,
};

export default async function NewTopicPage({
  searchParams,
}: {
  searchParams: Promise<{ node?: string | string[] }>;
}) {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const params = await searchParams;
  const rawNode = Array.isArray(params.node) ? params.node[0] : params.node;
  const initialNodeSlug = rawNode?.trim() || undefined;

  const db = getDb();
  const [tabs, nodes, eligibleMerchants] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listEligibleMerchantsForTradeTopic(db, access.auth.accountId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="mb-4 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            发布新 Topic
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            请在对应 Node 下发起结构化技术讨论或问题求助。
          </p>
        </header>
        <TopicComposer
          nodes={nodes}
          initialNodeSlug={initialNodeSlug}
          viewerTrustLevel={access.auth.user.trustLevel}
          eligibleMerchants={eligibleMerchants}
        />
      </section>
    </SiteShell>
  );
}
