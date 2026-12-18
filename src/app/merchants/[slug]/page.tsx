import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { MerchantStatusBadge, TradeTypeBadge } from "@/components/business";
import { ProfileShell } from "@/components/layout/ProfileShell";
import { SkeletonTopicList } from "@/components/skeleton";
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
import { formatDateTimeCn, formatMerchantType, formatReviewSentiment, formatTradeTopicStatus } from "@/shared/copy/labels";
import { formatCountryNameCn } from "@/shared/copy/locale-selectors";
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
  const access = await getServerViewerAccess();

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

  const [reputationSummary, publicReviews] = await Promise.all([
    getMerchantReputationPublicSummary(db, merchantRow.id),
    listMerchantPublicReviews(db, merchantRow.id, 20),
  ]);

  return (
    <ProfileShell viewer={access.state === "verified" ? access.auth.user : null}>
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
                  @{profile.slug}
                </p>
              </div>
            </div>

            <Alert variant="warning" className="text-xs leading-relaxed">
              <span className="font-medium">{profile.verificationFactBadgeLabel}：</span>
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
                <span>注册国家/地区：{formatCountryNameCn(profile.registrationCountryCode)}</span>
              ) : null}
              {profile.operatingCountryCode ? (
                <span>运营地区：{formatCountryNameCn(profile.operatingCountryCode)}</span>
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
            <p className="text-xs text-[var(--hp-text-muted)]">
              {reputationSummary.disclaimerText}
            </p>
            <div className="grid grid-cols-2 gap-3 rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] p-3.5 sm:grid-cols-4">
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
                <div className="text-[var(--hp-text-muted)]">评价积分</div>
                <div className="mt-0.5 text-sm font-semibold text-[var(--hp-text-primary)] tabular-nums">
                  {reputationSummary.weightedTotalScore}
                </div>
              </div>
            </div>

            {publicReviews.length > 0 ? (
              <List className="divide-y divide-[var(--hp-divider)] border-t border-[var(--hp-divider)]">
                {publicReviews.map((rev) => (
                  <ListItem key={rev.publicId} className="space-y-1.5 px-0 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--hp-text-muted)]">
                      <span>
                        {rev.reviewerParty.displayName} · 评价：
                        <span className="font-medium text-[var(--hp-text-primary)]">
                          {formatReviewSentiment(rev.sentiment)}
                        </span>
                      </span>
                      <span className="tabular-nums">
                        {rev.publishedAt ? formatDateTimeCn(rev.publishedAt) : ""}
                      </span>
                    </div>
                    <p className="break-words text-sm leading-relaxed text-[var(--hp-text-primary)]">
                      {rev.comment}
                    </p>
                    {rev.replyBody ? (
                      <p className="rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface-sunken)] px-3 py-2 text-xs text-[var(--hp-text-secondary)]">
                        {`商家回复：${rev.replyBody}`}
                      </p>
                    ) : null}
                  </ListItem>
                ))}
              </List>
            ) : null}
          </CardContent>
        </Card>

        <Suspense fallback={<SkeletonTopicList count={4} />}>
          <MerchantPublicTopicsSection merchantPublicId={profile.publicId} />
        </Suspense>
      </div>
    </ProfileShell>
  );
}

async function MerchantPublicTopicsSection({
  merchantPublicId,
}: {
  merchantPublicId: string;
}) {
  const topics = await listTopics(getDb(), {
    sort: "latest",
    merchantPublicIdOrSlug: merchantPublicId,
    page: 1,
    pageSize: 30,
  });

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle>{`名下公开交易与讨论帖子（${topics.items.length}）`}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {topics.items.length === 0 ? (
          <div className="p-4">
            <EmptyState compact title="暂无公开帖子" description="该商家暂未发布公开帖子。" />
          </div>
        ) : (
          <ul className="divide-y divide-[var(--hp-divider)] border-t border-[var(--hp-divider)]">
            {topics.items.map((item) => (
              <li
                key={item.publicId}
                className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs transition-colors hover:bg-[var(--hp-surface-hover)]/50"
              >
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
                  <div className="text-xs text-[var(--hp-text-muted)]">
                    版块：{item.node.name} · 发布者：@{item.author.username ?? "匿名"}
                    {item.trade ? ` · ${formatTradeTopicStatus(item.trade.tradeStatus)}` : ""}
                  </div>
                </div>
                <Badge variant="subtle" className="shrink-0 tabular-nums">
                  回复 {item.replyCount}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
