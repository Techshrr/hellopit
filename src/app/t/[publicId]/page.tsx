import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { MarkdownContent } from "@/components/discussion/MarkdownContent";
import {
  AppendTimeline,
  TopicAuthorControls,
} from "@/components/discussion/TopicAuthorControls";
import { TopicThreadClient } from "@/components/discussion/TopicThreadClient";
import { TradeTopicCard } from "@/components/discussion/TradeTopicCard";
import { TopicPreferenceBar } from "@/components/engagement/TopicPreferenceBar";
import { UpvoteButton } from "@/components/engagement/UpvoteButton";
import { SiteShell } from "@/components/layout/SiteShell";
import { ReportButton } from "@/components/moderation/ReportButton";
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
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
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

  const [tabs, access] = await Promise.all([
    listActiveTabs(db),
    getServerViewerAccess(),
  ]);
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

  const [nodes, replyPage] = await Promise.all([
    listActiveNodes(db, { tabSlug: topic.node.tabSlug }),
    topic.status === "hidden"
      ? Promise.resolve({
          items: [],
          page: 1,
          pageSize,
          totalFloors: 0,
          totalPages: 1,
        })
      : listTopicReplies(db, {
          topicPublicId: topic.publicId,
          page: targetPage,
          pageSize,
        }),
  ]);

  const [viewerUpvotes, viewerPrefs, eligibleMerchants] = viewerAccountId
    ? await Promise.all([
        listViewerUpvotedTargets(db, viewerAccountId, {
          topicPublicId: topic.publicId,
          replyPublicIds: replyPage.items
            .filter((item) => item.status === "active")
            .map((item) => item.publicId),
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
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      activeTabSlug={topic.node.tabSlug}
      activeNodeSlug={topic.node.slug}
      viewer={viewer}
    >
      <article className="rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)]">
        <header className="border-b border-[var(--hp-border)] px-5 py-4">
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-[var(--hp-text-muted)]">
            <Link
              href={`/?tab=${encodeURIComponent(topic.node.tabSlug)}`}
              className="hover:text-[var(--hp-text)] hover:underline"
            >
              {topic.node.tabName}
            </Link>
            <span>/</span>
            <Link
              href={`/n/${encodeURIComponent(topic.node.slug)}`}
              className="rounded bg-[var(--hp-surface-subtle)] px-2 py-0.5 text-[var(--hp-text-secondary)] ring-1 ring-[var(--hp-border)] hover:text-[var(--hp-text)]"
            >
              {topic.node.name}
            </Link>
          </div>

          <h1 className="text-xl leading-snug font-semibold tracking-tight text-[var(--hp-text)]">
            {topic.title}
          </h1>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[var(--hp-text-muted)]">
            {topic.author.deleted || !topic.author.username ? (
              <span>{topic.author.displayName}</span>
            ) : (
              <Link
                href={`/u/${encodeURIComponent(topic.author.username)}`}
                className="font-semibold text-[var(--hp-text-secondary)] hover:text-[var(--hp-accent)] hover:underline"
              >
                {topic.author.username}
              </Link>
            )}
            {topic.author.banned ? (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-950/70 dark:text-red-300">
                已封禁
              </span>
            ) : null}
            <span>·</span>
            <time dateTime={topic.createdAt}>
              发布于 {topic.createdAt.slice(0, 16).replace("T", " ")}
            </time>
            <span>·</span>
            <span className="hp-tabular">{topic.replyCount} 条回复</span>
          </div>
        </header>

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

        <div className="px-4 pb-3">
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

      <TopicThreadClient
        key={`${topic.publicId}-p${replyPage.page}`}
        topicPublicId={topic.publicId}
        topicAuthorUsername={topic.author.username}
        viewerPublicId={viewer?.publicId ?? null}
        topicIsLocked={topic.isLocked}
        canReply={Boolean(viewer)}
        initialReplies={replyPage.items}
        upvotedReplyPublicIds={viewerUpvotes.upvotedReplyPublicIds}
        page={replyPage.page}
        pageSize={replyPage.pageSize}
        totalFloors={replyPage.totalFloors}
        totalPages={replyPage.totalPages}
      />
    </SiteShell>
  );
}
