import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { listTopics } from "@/modules/discussion";
import {
  getMerchantReputationPublicSummary,
  listMerchantPublicReviews,
} from "@/modules/marketplace";
import {
  getMerchantByPublicIdOrSlug,
  getPublicMerchantProfile,
  MerchantError,
} from "@/modules/merchant";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `商家公开主页 — ${zhCN.site.name}`,
};

export default async function PublicMerchantProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const db = getDb();
  const [tabs, nodes, access] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
  ]);

  let profile;
  let merchantRow;
  try {
    const cleanSlug = decodeURIComponent(slug);
    [profile, merchantRow] = await Promise.all([
      getPublicMerchantProfile(db, cleanSlug),
      getMerchantByPublicIdOrSlug(db, cleanSlug),
    ]);
  } catch (err) {
    if (err instanceof MerchantError && err.status === 404) notFound();
    throw err;
  }

  const [topics, reputationSummary, publicReviews] = await Promise.all([
    listTopics(db, {
      sort: "latest",
      merchantPublicIdOrSlug: profile.publicId,
      page: 1,
      pageSize: 30,
    }),
    getMerchantReputationPublicSummary(db, merchantRow.id),
    listMerchantPublicReviews(db, merchantRow.id, 20),
  ]);

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
    >
      <section className="min-w-0 overflow-hidden space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="space-y-2 border-b border-neutral-100 pb-4 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {profile.displayName}
              </h1>
              <p className="mt-0.5 text-xs text-neutral-500">
                @{profile.slug} · {profile.publicId} · 类型：{profile.merchantType}
              </p>
            </div>
            <span
              className={`rounded px-2.5 py-1 text-xs font-medium ${
                profile.operatingStatus === "verified"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : profile.operatingStatus === "suspended"
                    ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                    : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
              }`}
            >
              {profile.verificationFactBadgeLabel}
            </span>
          </div>

          <p className="rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
            {profile.disclaimerText}
          </p>

          {profile.bio ? (
            <p className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
              {profile.bio}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
            {profile.registrationCountryCode ? (
              <span>注册国家/地区：{profile.registrationCountryCode}</span>
            ) : null}
            {profile.operatingCountryCode ? (
              <span>运营地区：{profile.operatingCountryCode}</span>
            ) : null}
            {profile.publicWebsiteUrl ? (
              <span>官网：{profile.publicWebsiteUrl}</span>
            ) : null}
            {profile.publicSupportUrl ? (
              <span>支持：{profile.publicSupportUrl}</span>
            ) : null}
            {profile.showPublicContactInfo && profile.publicContactInfo ? (
              <span>公开联系：{profile.publicContactInfo}</span>
            ) : null}
          </div>
        </header>

        <div className="space-y-3 rounded border border-neutral-100 bg-neutral-50/60 p-4 text-xs dark:border-neutral-800 dark:bg-neutral-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Merchant Reputation（独立交易评价概览）
            </h2>
            <span className="rounded bg-neutral-200/80 px-2 py-0.5 text-[11px] font-medium text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
              {reputationSummary.totalPublishedCount === 0
                ? "暂无已公开评价"
                : `加权好评率 ${reputationSummary.positiveRatePercent}% · 共 ${reputationSummary.totalPublishedCount} 条已公开`}
            </span>
          </div>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            {reputationSummary.disclaimerText}
          </p>
          <div className="flex flex-wrap gap-4 text-[11px] text-neutral-700 dark:text-neutral-300">
            <span>好评：{reputationSummary.positiveCount}</span>
            <span>中评：{reputationSummary.neutralCount}</span>
            <span>差评：{reputationSummary.negativeCount}</span>
            <span>加权总分：{reputationSummary.weightedTotalScore}</span>
          </div>

          {publicReviews.length > 0 ? (
            <ul className="space-y-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
              {publicReviews.map((rev) => (
                <li key={rev.publicId} className="rounded border border-neutral-200 bg-white p-2.5 dark:border-neutral-800 dark:bg-neutral-900">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                    <span>
                      {rev.reviewerParty.displayName} · 倾向：{rev.sentiment}（权重 {rev.weightFactor}）
                    </span>
                    <span>
                      {rev.publishedAt ? `${rev.publishedAt.slice(0, 16).replace("T", " ")} UTC` : ""}
                    </span>
                  </div>
                  <p className="mt-1 break-all sm:break-words text-neutral-800 dark:text-neutral-200">{rev.comment}</p>
                  {rev.replyBody ? (
                    <p className="mt-1.5 break-all sm:break-words rounded bg-neutral-50 px-2 py-1 text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      {`商家公开回复：${rev.replyBody}`}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            名下公开交易与讨论主题（{topics.items.length}）
          </h2>
          {topics.items.length === 0 ? (
            <p className="text-xs text-neutral-500">该商家暂未发布公开主题。</p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {topics.items.map((item) => (
                <div key={item.publicId} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <Link
                      href={`/t/${item.publicId}`}
                      className="font-medium text-neutral-900 hover:underline dark:text-neutral-100"
                    >
                      {item.title}
                    </Link>
                    <div className="mt-0.5 text-[11px] text-neutral-500">
                      节点：{item.node.name} · 经办人：@{item.author.username ?? "匿名"}
                      {item.trade
                        ? ` · ${item.trade.tradeKind} · ${item.trade.tradeStatus}`
                        : ""}
                    </div>
                  </div>
                  <span className="text-[11px] text-neutral-400">
                    回复 {item.replyCount}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </SiteShell>
  );
}
