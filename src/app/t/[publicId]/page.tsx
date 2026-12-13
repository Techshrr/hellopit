import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { getPublicTopicByPublicId } from "@/modules/discussion";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface TopicDetailPageProps {
  params: Promise<{ publicId: string }>;
}

function stripHtmlExcerpt(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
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

export default async function TopicDetailPage({ params }: TopicDetailPageProps) {
  const { publicId } = await params;
  const decodedId = decodeURIComponent(publicId);
  const db = getDb();

  const [tabs, topic, viewer] = await Promise.all([
    listActiveTabs(db),
    getPublicTopicByPublicId(db, decodedId),
    getVerifiedPublicViewer(),
  ]);

  if (!topic) {
    notFound();
  }

  const nodes = await listActiveNodes(db, { tabSlug: topic.node.tabSlug });

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      activeTabSlug={topic.node.tabSlug}
      activeNodeSlug={topic.node.slug}
      viewer={viewer}
    >
      <article className="rounded border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            <Link
              href={`/?tab=${encodeURIComponent(topic.node.tabSlug)}`}
              className="hover:underline"
            >
              {topic.node.tabName}
            </Link>
            <span>/</span>
            <Link
              href={`/n/${encodeURIComponent(topic.node.slug)}`}
              className="rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200"
            >
              {topic.node.name}
            </Link>
          </div>

          <h1 className="text-lg font-semibold leading-snug text-neutral-900 dark:text-neutral-100">
            {topic.title}
          </h1>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
            {topic.author.deleted || !topic.author.username ? (
              <span>{topic.author.displayName}</span>
            ) : (
              <Link
                href={`/u/${encodeURIComponent(topic.author.username)}`}
                className="font-medium text-neutral-700 hover:underline dark:text-neutral-300"
              >
                {topic.author.username}
              </Link>
            )}
            <span>·</span>
            <time dateTime={topic.createdAt}>
              发布于 {topic.createdAt.slice(0, 16).replace("T", " ")}
            </time>
            <span>·</span>
            <span>{topic.replyCount} 条回复</span>
          </div>
        </header>

        <div
          className="hp-markdown px-4 py-4 text-sm text-neutral-800 dark:text-neutral-200"
          dangerouslySetInnerHTML={{ __html: topic.bodyHtml }}
        />
      </article>

      <section className="rounded border border-neutral-200 bg-white px-4 py-3 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
        线性楼层回复与跨页锚点功能将在下一步回复模块上线。
      </section>
    </SiteShell>
  );
}
