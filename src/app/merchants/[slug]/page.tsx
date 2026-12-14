import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { listTopics } from "@/modules/discussion";
import { getPublicMerchantProfile, MerchantError } from "@/modules/merchant";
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
  try {
    profile = await getPublicMerchantProfile(db, decodeURIComponent(slug));
  } catch (err) {
    if (err instanceof MerchantError && err.status === 404) notFound();
    throw err;
  }

  const topics = await listTopics(db, {
    sort: "latest",
    merchantPublicIdOrSlug: profile.publicId,
    page: 1,
    pageSize: 30,
  });

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
    >
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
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
