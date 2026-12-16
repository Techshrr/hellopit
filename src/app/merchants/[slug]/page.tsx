import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { MerchantStatusBadge, TradeTypeBadge } from "@/components/business";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  List,
  ListItem,
} from "@/components/ui";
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
import {
  formatDateTimeCn,
  formatMerchantType,
  formatReviewSentiment,
  formatTradeTopicStatus,
} from "@/shared/copy/labels";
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
      <div className="space-y-4">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">
                    {profile.displayName}
                  </h1>
                  <Badge variant="outline">{formatMerchantType(profile.merchantType)}</Badge>
                  <MerchantStatusBadge status={profile.operatingStatus} />
                </div>
                <p className="mt-1 font-mono text-xs text-[var(--hp-text-muted)]">
                  @{profile.slug} · {profile.publicId}
                </p>
              </div>
              <Badge
                variant={
                  profile.operatingStatus === "verified"
                    ? "success"
                    : profile.operatingStatus === "suspended"
                      ? "danger"
                      : "neutral"
                }
                size="md"
                className="max-w-full whitespace-normal text-left leading-snug"
              >
                {profile.verificationFactBadgeLabel}
              </Badge>
            </div>

            <Alert variant="warning" className="text-[11px]">
              {profile.disclaimerText}
            </Alert>
          </CardHeader>

          <CardContent className="space-y-3">
            {profile.bio ? (
              <p className="text-[13px] leading-relaxed text-[var(--hp-text-secondary)]">
                {profile.bio}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--hp-text-muted)]">
              {profile.registrationCountryCode ? (
                <span>注册国家/地区：{profile.registrationCountryCode}</span>
              ) : null}
              {profile.operatingCountryCode ? (
                <span>运营地区：{profile.operatingCountryCode}</span>
              ) : null}
              {profile.publicWebsiteUrl ? <span>官网：{profile.publicWebsiteUrl}</span> : null}
              {profile.publicSupportUrl ? <span>支持：{profile.publicSupportUrl}</span> : null}
              {profile.showPublicContactInfo && profile.publicContactInfo ? (
                <span>公开联系：{profile.publicContactInfo}</span>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>商家信誉与交易评价概览</CardTitle>
            <Badge
              variant="neutral"
              className="max-w-full whitespace-normal text-left leading-snug tabular-nums"
            >
              {reputationSummary.totalPublishedCount === 0
                ? "暂无已公开评价"
                : `加权好评率 ${reputationSummary.positiveRatePercent}% · 共 ${reputationSummary.totalPublishedCount} 条已公开`}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-[11px] text-[var(--hp-text-muted)]">
              {reputationSummary.disclaimerText}
            </p>
            <div className="grid grid-cols-2 gap-2.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-3 sm:grid-cols-4">
              <div>
                <div className="text-[var(--hp-text-muted)]">好评</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--hp-success-fg)] tabular-nums">
                  {reputationSummary.positiveCount}
                </div>
              </div>
              <div>
                <div className="text-[var(--hp-text-muted)]">中评</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--hp-text-primary)] tabular-nums">
                  {reputationSummary.neutralCount}
                </div>
              </div>
              <div>
                <div className="text-[var(--hp-text-muted)]">差评</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--hp-error-fg)] tabular-nums">
                  {reputationSummary.negativeCount}
                </div>
              </div>
              <div>
                <div className="text-[var(--hp-text-muted)]">加权总分</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--hp-text-primary)] tabular-nums">
                  {reputationSummary.weightedTotalScore}
                </div>
              </div>
            </div>

            {publicReviews.length > 0 ? (
              <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                {publicReviews.map((rev) => (
                  <ListItem key={rev.publicId} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--hp-text-muted)]">
                      <span>
                        {rev.reviewerParty.displayName} · 评价：
                        {formatReviewSentiment(rev.sentiment)}（权重 {rev.weightFactor}）
                      </span>
                      <span className="tabular-nums">
                        {rev.publishedAt ? `${formatDateTimeCn(rev.publishedAt)} UTC` : ""}
                      </span>
                    </div>
                    <p className="break-words text-[var(--hp-text-primary)]">{rev.comment}</p>
                    {rev.replyBody ? (
                      <p className="rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface-sunken)] px-2.5 py-1.5 text-[11px] text-[var(--hp-text-secondary)]">
                        {`商家公开回复：${rev.replyBody}`}
                      </p>
                    ) : null}
                  </ListItem>
                ))}
              </List>
            ) : null}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>{`名下公开交易与讨论主题（${topics.items.length}）`}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {topics.items.length === 0 ? (
              <div className="p-4">
                <EmptyState compact title="暂无主题" description="该商家暂未发布公开主题。" />
              </div>
            ) : (
              <List>
                {topics.items.map((item) => (
                  <ListItem key={item.publicId} className="flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.trade ? <TradeTypeBadge kind={item.trade.tradeKind} /> : null}
                        <Link
                          href={`/t/${item.publicId}`}
                          className="font-medium text-sm text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
                        >
                          {item.title}
                        </Link>
                      </div>
                      <div className="text-[11px] text-[var(--hp-text-muted)]">
                        节点：{item.node.name} · 经办人：@{item.author.username ?? "匿名"}
                        {item.trade ? ` · ${formatTradeTopicStatus(item.trade.tradeStatus)}` : ""}
                      </div>
                    </div>
                    <Badge variant="subtle" className="shrink-0 tabular-nums">
                      回复 {item.replyCount}
                    </Badge>
                  </ListItem>
                ))}
              </List>
            )}
          </CardContent>
        </Card>
      </div>
    </SiteShell>
  );
}
