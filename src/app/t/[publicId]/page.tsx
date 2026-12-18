import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { TopicHeader, UserIdentity } from "@/components/business";
import { CopyLinkButton } from "@/components/discussion/CopyLinkButton";
import { MarkdownContent } from "@/components/discussion/MarkdownContent";
import {
  AppendTimeline,
  TopicAuthorControls,
} from "@/components/discussion/TopicAuthorControls";
import { TopicThreadClient } from "@/components/discussion/TopicThreadClient";
import { TradeTopicCard } from "@/components/discussion/TradeTopicCard";
import { TopicPreferenceBar } from "@/components/engagement/TopicPreferenceBar";
import { UpvoteButton } from "@/components/engagement/UpvoteButton";
import { ReadingShell } from "@/components/layout/ReadingShell";
import { ReportButton } from "@/components/moderation/ReportButton";
import { SkeletonReplyRow } from "@/components/skeleton";
import { Breadcrumb, buttonVariants, Card, SidebarSection } from "@/components/ui";
import { cn } from "@/design-system";
import {
  getPublicTopicByPublicId,
  listTopicReplies,
  resolveFloorPage,
} from "@/modules/discussion";
import {
  getViewerTopicPreferences,
  listViewerUpvotedTargets,
} from "@/modules/engagement";
import { listEligibleMerchantsForTradeTopic } from "@/modules/merchant";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface TopicDetailPageProps {
  params: Promise<{ publicId: string }>;
  searchParams: Promise<{ page?: string | string[]; floor?: string | string[]; pageSize?: string | string[] }>;
}

function stripHtmlExcerpt(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
}

function parsePositiveInt(raw?: string | string[]): number | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

export async function generateMetadata({
  params,
}: TopicDetailPageProps): Promise<Metadata> {
  const { publicId } = await params;
  const topic = await getPublicTopicByPublicId(getDb(), decodeURIComponent(publicId));
  if (!topic) {
    return {
      title: `${zhCN.errors.notFound} — ${zhCN.site.name}`,
    };
  }

  const canonicalUrl = new URL(
    `/t/${encodeURIComponent(topic.publicId)}`,
    getEnv().APP_URL
  ).toString();
  const description = stripHtmlExcerpt(topic.bodyHtml) || topic.title;

  return {
    title: `${topic.title} — ${zhCN.site.name}`,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: "article",
      title: topic.title,
      description,
      url: canonicalUrl,
      siteName: zhCN.site.name,
    },
  };
}

export default async function TopicDetailPage({
  params,
  searchParams,
}: TopicDetailPageProps) {
  const [{ publicId }, query] = await Promise.all([params, searchParams]);
  const decodedId = decodeURIComponent(publicId);
  const db = getDb();
  const env = getEnv();

  const pageSize = Math.min(100, parsePositiveInt(query.pageSize) ?? env.REPLY_PAGE_SIZE);
  const requestedFloor = parsePositiveInt(query.floor);
  const targetPage = requestedFloor
    ? resolveFloorPage(requestedFloor, pageSize)
    : (parsePositiveInt(query.page) ?? 1);

  const access = await getServerViewerAccess();
  const viewer = access.state === "verified" ? access.auth.user : null;
  const viewerAccountId = access.state === "verified" ? access.auth.accountId : null;

  const topic = await getPublicTopicByPublicId(
    db,
    decodedId,
    viewer
      ? {
          accountId: viewerAccountId ?? undefined,
          role: viewer.role,
          trustLevel: viewer.trustLevel,
        }
      : null
  );

  if (!topic) {
    notFound();
  }

  const [viewerUpvotes, viewerPrefs, eligibleMerchants] = viewerAccountId
    ? await Promise.all([
        listViewerUpvotedTargets(db, viewerAccountId, {
          topicPublicId: topic.publicId,
          replyPublicIds: [],
        }),
        getViewerTopicPreferences(db, viewerAccountId, topic.publicId),
        topic.trade && topic.trade.tradeKind !== "deal" && topic.trade.tradeStatus === "Active"
          ? listEligibleMerchantsForTradeTopic(db, viewerAccountId)
          : Promise.resolve([]),
      ])
    : [
        { topicUpvoted: false, upvotedReplyPublicIds: [] },
        { bookmarked: false, watched: false, ignored: false },
        [],
      ];

  const isPosterTradeManager = Boolean(
    viewer &&
      (viewer.publicId === topic.author.publicId ||
        (topic.authorPartyType === "merchant" &&
          topic.merchant &&
          eligibleMerchants.some((m) => m.publicId === topic.merchant!.publicId)))
  );

  return (
    <ReadingShell
      viewer={viewer}
      contextSidebar={
        <SidebarSection title="关于本帖与版块">
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--hp-text-muted)]">作者</span>
              <UserIdentity author={topic.author} showAvatar size="xs" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--hp-text-muted)]">所属版块</span>
              <Link
                href={`/n/${encodeURIComponent(topic.node.slug)}`}
                className="font-medium text-[var(--hp-accent-fg)] hover:underline"
              >
                {topic.node.name}
              </Link>
            </div>
            <div className="pt-1 flex gap-2">
              <Link
                href={`/n/${encodeURIComponent(topic.node.slug)}`}
                className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "flex-1")}
              >
                浏览版块更多帖子
              </Link>
            </div>
          </div>
        </SidebarSection>
      }
    >
      <Card>
        <article>
          <div className="border-b border-[var(--hp-divider)] px-5 py-2.5">
            <Breadcrumb
              items={[
                { label: "首页", href: "/" },
                { label: topic.node.tabName, href: `/?tab=${encodeURIComponent(topic.node.tabSlug)}` },
                { label: topic.node.name, href: `/n/${encodeURIComponent(topic.node.slug)}` },
              ]}
            />
          </div>

          <TopicHeader topic={topic} />

          <MarkdownContent html={topic.bodyHtml} className="px-5 py-5 text-[15px]" />

          {topic.trade ? (
            <TradeTopicCard
              topicPublicId={topic.publicId}
              trade={topic.trade}
              isAuthor={isPosterTradeManager}
              canSubmitIntent={Boolean(
                viewerAccountId &&
                  !isPosterTradeManager &&
                  topic.trade.tradeKind !== "deal" &&
                  topic.trade.tradeStatus === "Active"
              )}
              eligibleMerchants={eligibleMerchants
                .filter((m) => m.publicId !== topic.merchant?.publicId)
                .map((m) => ({
                  publicId: m.publicId,
                  displayName: m.displayName,
                }))}
            />
          ) : null}

          <div className="px-5 pb-4">
            <AppendTimeline appends={topic.appends} />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <UpvoteButton
                targetType="topic"
                targetPublicId={topic.publicId}
                initialCount={topic.upvoteCount}
                initialUpvoted={viewerUpvotes.topicUpvoted}
                canVote={Boolean(viewer)}
                isOwnContent={Boolean(viewer && viewer.publicId === topic.author.publicId)}
              />
              <CopyLinkButton />
              {viewer && topic.status === "active" ? (
                <>
                  <TopicPreferenceBar
                    topicPublicId={topic.publicId}
                    initial={viewerPrefs}
                  />
                  <ReportButton targetType="topic" targetPublicId={topic.publicId} />
                </>
              ) : null}
            </div>
            {viewer && viewer.publicId === topic.author.publicId ? (
              <TopicAuthorControls
                topicPublicId={topic.publicId}
                initialTitle={topic.title}
                initialMarkdown={topic.bodyMarkdown}
                isAuthor
                isActive={topic.status === "active"}
                isLocked={topic.isLocked}
              />
            ) : null}
          </div>
        </article>
      </Card>

      <Suspense
        fallback={
          <div
            role="status"
            aria-busy="true"
            aria-label="回复列表加载中"
            className="divide-y divide-[var(--hp-divider)] rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]"
          >
            <SkeletonReplyRow />
            <SkeletonReplyRow />
            <SkeletonReplyRow />
          </div>
        }
      >
        <TopicRepliesSection
          topicPublicId={topic.publicId}
          topicStatus={topic.status}
          topicAuthorUsername={topic.author.username}
          topicIsLocked={topic.isLocked}
          viewerPublicId={viewer?.publicId ?? null}
          viewerAccountId={viewerAccountId}
          canReply={Boolean(viewer)}
          targetPage={targetPage}
          pageSize={pageSize}
        />
      </Suspense>
    </ReadingShell>
  );
}

async function TopicRepliesSection({
  topicPublicId,
  topicStatus,
  topicAuthorUsername,
  topicIsLocked,
  viewerPublicId,
  viewerAccountId,
  canReply,
  targetPage,
  pageSize,
}: {
  topicPublicId: string;
  topicStatus: string;
  topicAuthorUsername: string | null;
  topicIsLocked: boolean;
  viewerPublicId: string | null;
  viewerAccountId: number | null;
  canReply: boolean;
  targetPage: number;
  pageSize: number;
}) {
  const db = getDb();
  const replyPage =
    topicStatus === "hidden"
      ? {
          items: [],
          page: 1,
          pageSize,
          totalFloors: 0,
          totalPages: 1,
        }
      : await listTopicReplies(db, {
          topicPublicId,
          page: targetPage,
          pageSize,
        });

  const replyPublicIds = replyPage.items
    .filter((item) => item.status === "active")
    .map((item) => item.publicId);

  const upvotedReplyPublicIds =
    viewerAccountId && replyPublicIds.length > 0
      ? (
          await listViewerUpvotedTargets(db, viewerAccountId, {
            topicPublicId,
            replyPublicIds,
          })
        ).upvotedReplyPublicIds
      : [];

  return (
    <TopicThreadClient
      key={`${topicPublicId}-p${replyPage.page}`}
      topicPublicId={topicPublicId}
      topicAuthorUsername={topicAuthorUsername}
      viewerPublicId={viewerPublicId}
      topicIsLocked={topicIsLocked}
      canReply={canReply}
      initialReplies={replyPage.items}
      upvotedReplyPublicIds={upvotedReplyPublicIds}
      page={replyPage.page}
      pageSize={replyPage.pageSize}
      totalFloors={replyPage.totalFloors}
      totalPages={replyPage.totalPages}
    />
  );
}
