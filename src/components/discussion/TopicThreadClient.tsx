"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from "react";
import { UpvoteButton } from "@/components/engagement/UpvoteButton";
import { ImageUploadZone, type UploadedImageInfo } from "@/components/media/ImageUploadZone";
import type { PublicReplyItem } from "@/modules/discussion";
import type { NotificationStreamSignal } from "@/modules/notification";
import { AppendTimeline } from "./TopicAuthorControls";

export interface TopicThreadClientProps {
  topicPublicId: string;
  topicAuthorUsername: string | null;
  viewerPublicId?: string | null;
  topicIsLocked: boolean;
  canReply: boolean;
  initialReplies: PublicReplyItem[];
  upvotedReplyPublicIds?: string[];
  page: number;
  pageSize: number;
  totalFloors: number;
  totalPages: number;
}

type PreviewPopoverState =
  | { kind: "floor"; floor: number; loading: boolean; html?: string; author?: string; error?: string }
  | { kind: "mention"; username: string; loading: boolean; trustLevel?: number; deleted?: boolean; error?: string }
  | null;

export function TopicThreadClient({
  topicPublicId,
  topicAuthorUsername,
  viewerPublicId = null,
  topicIsLocked,
  canReply,
  initialReplies,
  upvotedReplyPublicIds = [],
  page,
  pageSize,
  totalFloors,
  totalPages,
}: TopicThreadClientProps) {
  const router = useRouter();
  const [replies, setReplies] = useState(initialReplies);
  const [highlightFloor, setHighlightFloor] = useState<number | null>(null);
  const [popover, setPopover] = useState<PreviewPopoverState>(null);

  const upvotedSet = useMemo(() => new Set(upvotedReplyPublicIds), [upvotedReplyPublicIds]);
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [uploadedAssetIds, setUploadedAssetIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingNewReplyCount, setPendingNewReplyCount] = useState(0);

  // 克制的 SSE 新回复提示：仅展示「有 N 条新回复，点击加载」，绝不自动插入打断阅读或抢占滚动
  useEffect(() => {
    if (!canReply) return;
    const es = new EventSource(
      `/api/v1/notifications/stream?topicPublicId=${encodeURIComponent(topicPublicId)}`
    );
    const onTopicReply = (evt: MessageEvent) => {
      try {
        const signal = JSON.parse(String(evt.data)) as NotificationStreamSignal;
        if (signal.topicPublicId === topicPublicId) {
          setPendingNewReplyCount((prev) => prev + 1);
        }
      } catch {
        // ignore
      }
    };
    es.addEventListener("topic_reply", onTopicReply as EventListener);
    return () => {
      es.removeEventListener("topic_reply", onTopicReply as EventListener);
      es.close();
    };
  }, [canReply, topicPublicId]);

  async function handleLoadNewReplies() {
    setPendingNewReplyCount(0);
    const res = await fetch(
      `/api/v1/topics/${encodeURIComponent(topicPublicId)}/replies?page=${page}&pageSize=${pageSize}`
    );
    if (res.ok) {
      const json = (await res.json()) as { items: PublicReplyItem[] };
      if (Array.isArray(json.items)) {
        setReplies(json.items);
      }
    }
    router.refresh();
  }

  // 跨页楼层锚点精准解析（#reply-<floor>）
  useEffect(() => {
    const syncHashFloor = () => {
      const match = /^#reply-(\d+)$/.exec(window.location.hash);
      if (!match?.[1]) return;
      const targetFloor = Number(match[1]);
      if (!Number.isInteger(targetFloor) || targetFloor <= 0) return;

      const targetPage = Math.max(1, Math.ceil(targetFloor / pageSize));
      if (targetPage !== page && targetPage <= totalPages) {
        router.replace(
          `/t/${encodeURIComponent(topicPublicId)}?page=${targetPage}&pageSize=${pageSize}#reply-${targetFloor}`
        );
        return;
      }

      setHighlightFloor(targetFloor);
      const el = document.getElementById(`reply-${targetFloor}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    };

    syncHashFloor();
    window.addEventListener("hashchange", syncHashFloor);
    return () => window.removeEventListener("hashchange", syncHashFloor);
  }, [page, pageSize, totalPages, topicPublicId, router]);

  // @成员 / #楼层 自动补全候选项
  const mentionSuggestions = useMemo(() => {
    const names = new Set<string>();
    if (topicAuthorUsername) names.add(topicAuthorUsername);
    for (const r of replies) {
      if (r.author.username) names.add(r.author.username);
    }
    return Array.from(names).slice(0, 8);
  }, [replies, topicAuthorUsername]);

  const autocompleteHint = useMemo(() => {
    const atMatch = /(?:^|\s)@([A-Za-z0-9_]*)$/.exec(bodyMarkdown);
    if (atMatch) {
      const q = (atMatch[1] ?? "").toLowerCase();
      const matched = mentionSuggestions.filter((u) => u.toLowerCase().startsWith(q));
      if (matched.length > 0) {
        return { kind: "mention" as const, items: matched };
      }
    }
    const floorMatch = /(?:^|\s)#(\d*)$/.exec(bodyMarkdown);
    if (floorMatch && totalFloors > 0) {
      const prefix = floorMatch[1] ?? "";
      const candidates = Array.from({ length: Math.min(totalFloors, 50) }, (_, i) => String(i + 1))
        .filter((f) => f.startsWith(prefix))
        .slice(-6);
      if (candidates.length > 0) {
        return { kind: "floor" as const, items: candidates };
      }
    }
    return null;
  }, [bodyMarkdown, mentionSuggestions, totalFloors]);

  function applySuggestion(tokenText: string) {
    if (autocompleteHint?.kind === "mention") {
      setBodyMarkdown((prev) => prev.replace(/@([A-Za-z0-9_]*)$/, `@${tokenText} `));
    } else if (autocompleteHint?.kind === "floor") {
      setBodyMarkdown((prev) => prev.replace(/#(\d*)$/, `#${tokenText} `));
    }
  }

  async function handleContainerClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const floorLink = target.closest("[data-floor-ref]") as HTMLElement | null;
    if (floorLink) {
      event.preventDefault();
      const floor = Number(floorLink.getAttribute("data-floor-ref"));
      if (!Number.isInteger(floor) || floor <= 0) return;
      setPopover({ kind: "floor", floor, loading: true });

      const res = await fetch(
        `/api/v1/topics/${encodeURIComponent(topicPublicId)}/replies/${floor}`
      );
      if (!res.ok) {
        setPopover({ kind: "floor", floor, loading: false, error: "目标楼层不存在或已隐藏" });
        return;
      }
      const data = (await res.json()) as { reply: PublicReplyItem };
      setPopover({
        kind: "floor",
        floor,
        loading: false,
        author: data.reply.author.displayName,
        html: data.reply.bodyHtml,
      });
      return;
    }

    const mentionLink = target.closest("[data-mention-username]") as HTMLElement | null;
    if (mentionLink) {
      event.preventDefault();
      const username = mentionLink.getAttribute("data-mention-username");
      if (!username) return;
      setPopover({ kind: "mention", username, loading: true });

      const res = await fetch(`/api/v1/users/${encodeURIComponent(username)}`);
      if (!res.ok) {
        setPopover({ kind: "mention", username, loading: false, error: "用户信息暂不可用" });
        return;
      }
      const data = (await res.json()) as
        | { kind: "active"; profile: { trustLevel: number } }
        | { kind: "deleted" };
      if (data.kind === "deleted") {
        setPopover({ kind: "mention", username, loading: false, deleted: true });
      } else {
        setPopover({
          kind: "mention",
          username,
          loading: false,
          trustLevel: data.profile.trustLevel,
        });
      }
    }
  }

  function jumpToFloor(floor: number) {
    setPopover(null);
    const targetPage = Math.max(1, Math.ceil(floor / pageSize));
    if (targetPage === page) {
      window.location.hash = `reply-${floor}`;
      setHighlightFloor(floor);
      document.getElementById(`reply-${floor}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    router.push(
      `/t/${encodeURIComponent(topicPublicId)}?page=${targetPage}&pageSize=${pageSize}#reply-${floor}`
    );
  }

  function handleImageUploaded(asset: UploadedImageInfo) {
    setUploadedAssetIds((prev) =>
      prev.includes(asset.publicId) ? prev : [...prev, asset.publicId]
    );
    setBodyMarkdown((prev) => {
      const prefix = prev && !prev.endsWith("\n") ? "\n" : "";
      return `${prev}${prefix}![图片](${asset.url})\n`;
    });
  }

  async function handleReplySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/v1/topics/${encodeURIComponent(topicPublicId)}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bodyMarkdown,
          mediaAssetPublicIds: uploadedAssetIds,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: PublicReplyItem;
        error?: { message?: string };
      };
      if (!res.ok || !data.reply) {
        setError(data.error?.message ?? "发布回复失败");
        return;
      }

      setBodyMarkdown("");
      setUploadedAssetIds([]);
      const targetPage = Math.max(1, Math.ceil(data.reply.floor / pageSize));
      if (targetPage === page) {
        setReplies((prev) => [...prev, data.reply!]);
        router.refresh();
      } else {
        router.push(
          `/t/${encodeURIComponent(topicPublicId)}?page=${targetPage}&pageSize=${pageSize}#reply-${data.reply.floor}`
        );
      }
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3" onClick={(e) => void handleContainerClick(e)}>
      {popover ? (
        <div
          role="dialog"
          aria-label="引用上下文浮层预览"
          className="rounded border border-neutral-300 bg-white p-3 text-xs shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
        >
          <div className="mb-1.5 flex items-center justify-between border-b border-neutral-100 pb-1 dark:border-neutral-800">
            <span className="font-semibold">
              {popover.kind === "floor"
                ? `引用预览 #${popover.floor}${popover.author ? ` · ${popover.author}` : ""}`
                : `成员预览 @${popover.username}`}
            </span>
            <div className="flex items-center gap-2">
              {popover.kind === "floor" ? (
                <button
                  type="button"
                  onClick={() => jumpToFloor(popover.floor)}
                  className="text-neutral-700 underline dark:text-neutral-200"
                >
                  跳转至 #{popover.floor}
                </button>
              ) : (
                <Link href={`/u/${encodeURIComponent(popover.username)}`} className="underline">
                  打开个人主页
                </Link>
              )}
              <button
                type="button"
                onClick={() => setPopover(null)}
                className="text-neutral-400 hover:text-neutral-700"
              >
                关闭
              </button>
            </div>
          </div>

          {popover.loading ? (
            <p className="text-neutral-500">加载预览中...</p>
          ) : popover.error ? (
            <p className="text-red-600">{popover.error}</p>
          ) : popover.kind === "floor" ? (
            <div
              className="hp-markdown text-neutral-800 dark:text-neutral-200"
              dangerouslySetInnerHTML={{ __html: popover.html ?? "" }}
            />
          ) : popover.deleted ? (
            <p className="text-neutral-500">该账号已完成注销。</p>
          ) : (
            <p className="text-neutral-700 dark:text-neutral-300">
              当前信任等级：TL{popover.trustLevel ?? 0}
            </p>
          )}
        </div>
      ) : null}

      <section className="rounded border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
          <span>共 {totalFloors} 条线性楼层回复</span>
          {totalPages > 1 ? (
            <div className="flex items-center gap-1">
              {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((p) => (
                <Link
                  key={p}
                  href={`/t/${encodeURIComponent(topicPublicId)}?page=${p}&pageSize=${pageSize}`}
                  className={`rounded px-2 py-0.5 ${
                    p === page
                      ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                      : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  }`}
                >
                  {p}
                </Link>
              ))}
            </div>
          ) : null}
        </header>

        {pendingNewReplyCount > 0 ? (
          <div className="border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-200">
            <button
              type="button"
              onClick={() => void handleLoadNewReplies()}
              className="font-medium underline hover:opacity-80"
            >
              {`有 ${pendingNewReplyCount} 条新回复，点击加载`}
            </button>
          </div>
        ) : null}

        {replies.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            暂无回复，欢迎抢先发表第 #1 楼看法。
          </div>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {replies.map((reply) => (
              <div
                key={reply.publicId}
                id={`reply-${reply.floor}`}
                className={`px-4 py-3 transition ${
                  highlightFloor === reply.floor
                    ? "bg-amber-50/70 dark:bg-amber-950/20"
                    : ""
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <div className="flex items-center gap-2">
                    {reply.author.deleted || !reply.author.username ? (
                      <span>{reply.author.displayName}</span>
                    ) : (
                      <Link
                        href={`/u/${encodeURIComponent(reply.author.username)}`}
                        className="font-medium text-neutral-800 hover:underline dark:text-neutral-200"
                      >
                        {reply.author.username}
                      </Link>
                    )}
                    {reply.author.banned ? (
                      <span className="rounded bg-red-100 px-1 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                        已封禁
                      </span>
                    ) : null}
                    <span>·</span>
                    <time dateTime={reply.createdAt}>
                      {reply.createdAt.slice(0, 16).replace("T", " ")}
                    </time>
                  </div>

                  <a
                    href={`#reply-${reply.floor}`}
                    onClick={() => setHighlightFloor(reply.floor)}
                    className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                  >
                    #{reply.floor}
                  </a>
                </div>

                <div
                  className="hp-markdown text-sm text-neutral-800 dark:text-neutral-200"
                  dangerouslySetInnerHTML={{ __html: reply.bodyHtml }}
                />

                <AppendTimeline appends={reply.appends} />

                {reply.status === "active" ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <UpvoteButton
                      targetType="reply"
                      targetPublicId={reply.publicId}
                      initialCount={reply.upvoteCount}
                      initialUpvoted={upvotedSet.has(reply.publicId)}
                      canVote={canReply}
                      isOwnContent={Boolean(viewerPublicId && viewerPublicId === reply.author.publicId)}
                    />
                  </div>
                ) : null}

                {viewerPublicId &&
                viewerPublicId === reply.author.publicId &&
                reply.status === "active" &&
                !topicIsLocked ? (
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        const next = window.prompt("修改回复内容：", reply.bodyMarkdown);
                        if (!next) return;
                        void fetch(`/api/v1/replies/${encodeURIComponent(reply.publicId)}`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ bodyMarkdown: next }),
                        }).then((res) => {
                          if (res.ok) router.refresh();
                        });
                      }}
                      className="text-neutral-500 underline hover:text-neutral-800"
                    >
                      限时编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const extra = window.prompt("追加不可变 Append（最多 2,000 字）：");
                        if (!extra) return;
                        void fetch(`/api/v1/replies/${encodeURIComponent(reply.publicId)}/appends`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ bodyMarkdown: extra }),
                        }).then((res) => {
                          if (res.ok) router.refresh();
                        });
                      }}
                      className="text-neutral-500 underline hover:text-neutral-800"
                    >
                      Append
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void fetch(`/api/v1/replies/${encodeURIComponent(reply.publicId)}/withdraw`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: "{}",
                        }).then((res) => {
                          if (res.ok) router.refresh();
                        });
                      }}
                      className="text-red-600 underline hover:text-red-800"
                    >
                      撤回
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        {topicIsLocked ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            该 Topic 已被锁定，暂停接收新回复。
          </p>
        ) : !canReply ? (
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            请先{" "}
            <Link href="/login" className="underline">
              登录并完成邮箱验证
            </Link>{" "}
            后再参与线性楼层讨论。
          </p>
        ) : (
          <form onSubmit={handleReplySubmit} className="space-y-3">
            <div className="flex items-center justify-between text-xs font-medium text-neutral-700 dark:text-neutral-300">
              <label htmlFor="reply-markdown">添加回复（按 r 快捷聚焦，支持 @成员 与 #楼层）</label>
            </div>

            {error ? (
              <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            ) : null}

            <textarea
              id="reply-markdown"
              data-shortcut-reply
              rows={4}
              required
              value={bodyMarkdown}
              onChange={(e) => setBodyMarkdown(e.target.value)}
              placeholder="输入回复内容（支持 GFM Markdown、@用户名 与 #楼层引用）"
              className="w-full rounded border border-neutral-300 bg-white p-2.5 font-mono text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />

            {autocompleteHint ? (
              <div className="flex flex-wrap items-center gap-1.5 rounded border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-800">
                <span className="text-neutral-500">
                  {autocompleteHint.kind === "mention" ? "建议提及：" : "建议楼层："}
                </span>
                {autocompleteHint.items.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => applySuggestion(item)}
                    className="rounded border border-neutral-300 bg-white px-2 py-0.5 text-[11px] hover:bg-neutral-100 dark:border-neutral-600 dark:bg-neutral-900"
                  >
                    {autocompleteHint.kind === "mention" ? `@${item}` : `#${item}`}
                  </button>
                ))}
              </div>
            ) : null}

            <ImageUploadZone onUploaded={handleImageUploaded} />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="rounded bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900"
              >
                {submitting ? "发送中..." : "发送回复"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
