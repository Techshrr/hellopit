import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { TransactionDetailClient } from "@/components/marketplace/TransactionDetailClient";
import {
  getMarketplaceDeps,
  getTradeTransactionDetail,
  getTransactionReviewsForParticipant,
  MarketplaceError,
} from "@/modules/marketplace";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `交易详情工作台 — ${zhCN.site.name}`,
};

export default async function TransactionDetailPage(props: {
  params: Promise<{ publicId: string }>;
}) {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const { publicId } = await props.params;
  const db = getDb();
  const [tabs, nodes] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
  ]);

  let detail;
  let reviewsPanel;
  try {
    const decoded = decodeURIComponent(publicId);
    detail = await getTradeTransactionDetail(db, decoded, access.auth.accountId);
    reviewsPanel = await getTransactionReviewsForParticipant(
      { ...getMarketplaceDeps(), db },
      decoded,
      access.auth.accountId
    );
  } catch (err) {
    if (err instanceof MarketplaceError && err.status === 404) {
      notFound();
    }
    return (
      <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
        <section className="rounded border border-red-200 bg-red-50 p-5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          无权访问该笔交易记录（仅交易参与方及对应商家 Owner / Trade Manager 可查看）。
        </section>
      </SiteShell>
    );
  }

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <TransactionDetailClient
        initialTransaction={detail}
        initialReviews={reviewsPanel}
        viewerPublicId={access.auth.user.publicId}
      />
    </SiteShell>
  );
}
