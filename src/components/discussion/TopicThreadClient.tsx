"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { UpvoteButton } from "@/components/engagement/UpvoteButton";
import { ImageUploadZone, type UploadedImageInfo } from "@/components/media/ImageUploadZone";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  Textarea,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicReplyItem } from "@/modules/discussion";
import { formatDateTimeCn } from "@/shared/copy/labels";
import { MarkdownContent } from "./MarkdownContent";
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

const TOPIC_STREAM_KINDS = [
  "topic.reply_created",
  "topic.updated",
  "topic.appended",
  "topic.moderated",
  "topic.engagement_changed",
] as const;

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
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [replies, setReplies] = useState(initialReplies);
  const [isLocked, setIsLocked] = useState(topicIsLocked);
  const [liveTotalFloors, setLiveTotalFloors] = useState(totalFloors);
  const [liveTotalPages, setLiveTotalPages] = useState(totalPages);
  const [highlightFloor, setHighlightFloor] = useState<number | null>(null);
  const [popover, setPopover] = useState<PreviewPopoverState>(null);

  const upvotedSet = useMemo(() => new Set(upvotedReplyPublicIds), [upvotedReplyPublicIds]);
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [replyTarget, setReplyTarget] = useState<{ floor: number; username: string | null } | null>(null);
  const [uploadedAssetIds, setUploadedAssetIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingNewReplyCount, setPendingNewReplyCount] = useState(0);
  const [withdrawTargetId, setWithdrawTargetId] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const knownReplyIdsRef = useRef<Set<string>>(new Set(initialReplies.map((r) => r.publicId)));

  const [activeReplyAction, setActiveReplyAction] = useState<{
    replyPublicId: string;
    mode: "edit" | "append";
    draft: string;
    busy: boolean;
    error: string | null;
  } | null>(null);

  const syncRepliesInPlace = useCallback(async () => {
    const res = await fetch(
      `/api/v1/topics/${encodeURIComponent(topicPublicId)}/replies?page=${page}&pageSize=${pageSize}`,
      { cache: "no-store" }
    );
    if (!res.ok) return;
    const json = (await res.json()) as {
      items?: PublicReplyItem[];
      totalFloors?: number;
      totalPages?: number;
    };
    if (Array.isArray(json.items)) {
      setReplies(json.items);
      for (const item of json.items) {
        knownReplyIdsRef.current.add(item.publicId);
      }
    }
    if (typeof json.totalFloors === "number") {
      setLiveTotalFloors(json.totalFloors);
    }
    if (typeof json.totalPages === "number") {
      setLiveTotalPages(json.totalPages);
    }
  }, [topicPublicId, page, pageSize]);

  const handleTopicStreamEvent = useCallback(
    (evt: IncomingStreamEvent) => {
      if (!("payload" in evt)) return;
      const payload = evt.payload as Record<string, unknown>;
      if (payload.topicPublicId && payload.topicPublicId !== topicPublicId) return;

      if (evt.kind === "topic.reply_created") {
        const replyId = typeof payload.replyPublicId === "string" ? payload.replyPublicId : "";
        if (replyId && knownReplyIdsRef.current.has(replyId)) {
          return;
        }
        if (replyId) knownReplyIdsRef.current.add(replyId);
        if (typeof payload.replyCount === "number") {
          setLiveTotalFloors((prev) => Math.max(prev, payload.replyCount as number));
        }
        setPendingNewReplyCount((prev) => prev + 1);
        return;
      }

      if (evt.kind === "topic.moderated") {
        if (typeof payload.isLocked === "boolean") {
          setIsLocked(payload.isLocked);
        }
        if (payload.action === "reply_hidden" || payload.action === "reply_purged") {
          void syncRepliesInPlace();
        }
        return;
      }

      if (evt.kind === "topic.updated") {
        if (payload.action === "reply_edited" || payload.action === "reply_withdrawn") {
          void syncRepliesInPlace();
        }
        return;
      }

      if (evt.kind === "topic.appended") {
        if (payload.targetType === "reply") {
          void syncRepliesInPlace();
        }
        return;
      }

      if (evt.kind === "topic.engagement_changed" && payload.targetType === "reply") {
        const targetId = typeof payload.targetPublicId === "string" ? payload.targetPublicId : "";
        const upvoteCount = typeof payload.upvoteCount === "number" ? payload.upvoteCount : undefined;
        if (!targetId || upvoteCount === undefined) return;
        setReplies((prev) =>
          prev.map((r) => (r.publicId === targetId ? { ...r, upvoteCount } : r))
        );
      }
    },
    [topicPublicId, syncRepliesInPlace]
  );

  useRealtimeStream({
    url: `/api/v1/stream/community?topicPublicId=${encodeURIComponent(topicPublicId)}`,
    eventKinds: TOPIC_STREAM_KINDS,
    onEvent: handleTopicStreamEvent,
    onFallbackPoll: syncRepliesInPlace,
  });

  async function handleLoadNewReplies() {
    setPendingNewReplyCount(0);
    await syncRepliesInPlace();
  }

  useEffect(() => {
    if (!popover) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPopover(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [popover]);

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

  function handleQuoteReply(floor: number, username: string | null) {
    setReplyTarget({ floor, username });
    const quotePrefix = username ? `#${floor} @${username} ` : `#${floor} `;
    setBodyMarkdown((prev) => {
      if (prev.includes(quotePrefix.trim())) return prev;
      return prev.trim().length > 0 ? `${prev}\n${quotePrefix}` : quotePrefix;
    });
    replyInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    replyInputRef.current?.focus();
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
        const msg = data.error?.message ?? "发布回复失败";
        setError(msg);
        toast.error(msg);
        return;
      }

      setBodyMarkdown("");
      setReplyTarget(null);
      setUploadedAssetIds([]);
      knownReplyIdsRef.current.add(data.reply.publicId);
      setLiveTotalFloors((prev) => Math.max(prev, data.reply!.floor));
      toast.success(`回复 #${data.reply.floor} 已发送`);
      const targetPage = Math.max(1, Math.ceil(data.reply.floor / pageSize));
      if (targetPage === page) {
        setReplies((prev) => [...prev, data.reply!]);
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

  async function submitInlineReplyAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeReplyAction || activeReplyAction.busy) return;
    setActiveReplyAction({ ...activeReplyAction, busy: true, error: null });

    try {
      const url =
        activeReplyAction.mode === "edit"
          ? `/api/v1/replies/${encodeURIComponent(activeReplyAction.replyPublicId)}`
          : `/api/v1/replies/${encodeURIComponent(activeReplyAction.replyPublicId)}/appends`;
      const res = await fetch(url, {
        method: activeReplyAction.mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: activeReplyAction.draft }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setActiveReplyAction({
          ...activeReplyAction,
          busy: false,
          error: json.error?.message ?? "保存失败，请检查内容及权限窗口",
        });
        return;
      }
      setActiveReplyAction(null);
      toast.success(activeReplyAction.mode === "edit" ? "已更新回复内容" : "补充说明已发布");
      await handleLoadNewReplies();
    } catch {
      setActiveReplyAction({
        ...activeReplyAction,
        busy: false,
        error: "网络请求失败",
      });
    }
  }

  async function handleConfirmWithdrawReply() {
    if (!withdrawTargetId || withdrawing) return;
    setWithdrawing(true);
    try {
      const res = await fetch(`/api/v1/replies/${encodeURIComponent(withdrawTargetId)}/withdraw`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        toast.error(json.error?.message ?? "撤回回复失败");
        return;
      }
      setWithdrawTargetId(null);
      toast.success("已撤回回复（楼层编号保留占位）");
      await handleLoadNewReplies();
    } finally {
      setWithdrawing(false);
    }
  }

  return (
    <div className="space-y-3" onClick={(e) => void handleContainerClick(e)}>
      {popover ? (
        <div
          role="dialog"
          aria-label="引用上下文浮层预览"
          className="rounded-[var(--hp-radius-lg)] border border-[var(--hp-border-strong)] bg-[var(--hp-surface-elevated)] p-3.5 text-xs shadow-[var(--hp-shadow-md)]"
        >
          <div className="mb-2 flex items-center justify-between border-b border-[var(--hp-divider)] pb-1.5">
            <span className="font-semibold text-[var(--hp-text-primary)]">
              {popover.kind === "floor"
                ? `引用预览 #${popover.floor}${popover.author ? ` · ${popover.author}` : ""}`
                : `用户卡片 @${popover.username}`}
            </span>
            <div className="flex items-center gap-3">
              {popover.kind === "floor" ? (
                <button
                  type="button"
                  onClick={() => jumpToFloor(popover.floor)}
                  className="font-medium text-[var(--hp-accent)] hover:underline cursor-pointer"
                >
                  跳转至 #{popover.floor}
                </button>
              ) : (
                <Link
                  href={`/u/${encodeURIComponent(popover.username)}`}
                  className="font-medium text-[var(--hp-accent)] hover:underline"
                >
                  打开个人主页
                </Link>
              )}
              <button
                type="button"
                onClick={() => setPopover(null)}
                className="text-[var(--hp-text-muted)] hover:text-[var(--hp-text-primary)] cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>

          {popover.loading ? (
            <p className="text-[var(--hp-text-muted)]">正在加载内容...</p>
          ) : popover.error ? (
            <p className="text-[var(--hp-error-fg)]">{popover.error}</p>
          ) : popover.kind === "floor" ? (
            <MarkdownContent html={popover.html ?? ""} className="text-xs" />
          ) : popover.deleted ? (
            <p className="text-[var(--hp-text-muted)]">该账号已完成注销。</p>
          ) : (
            <p className="text-[var(--hp-text-secondary)]">
              当前信任等级：{popover.trustLevel ?? 0} 级
            </p>
          )}
        </div>
      ) : null}

      <Card>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hp-divider)] px-4 py-2.5 text-xs text-[var(--hp-text-muted)]">
          <span className="font-medium text-[var(--hp-text-secondary)] tabular-nums">
            共 {liveTotalFloors} 条回复
          </span>
          {liveTotalPages > 1 ? (
            <div className="flex items-center gap-1">
              {Array.from({ length: liveTotalPages }, (_, idx) => idx + 1).map((p) => (
                <Link
                  key={p}
                  href={`/t/${encodeURIComponent(topicPublicId)}?page=${p}&pageSize=${pageSize}`}
                  className={cn(
                    "rounded-[var(--hp-radius-sm)] px-2 py-0.5 font-medium tabular-nums no-underline transition-colors",
                    p === page
                      ? "bg-[var(--hp-primary)] text-[var(--hp-primary-fg)]"
                      : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)]"
                  )}
                >
                  {p}
                </Link>
              ))}
            </div>
          ) : null}
        </header>

        {pendingNewReplyCount > 0 ? (
          <div
            role="status"
            data-testid="live-new-replies-banner"
            className="flex items-center justify-between border-b border-[var(--hp-info-border)] bg-[var(--hp-info-bg)] px-4 py-2 text-xs text-[var(--hp-info-fg)]"
          >
            <button
              type="button"
              onClick={() => void handleLoadNewReplies()}
              className="font-medium underline hover:opacity-80 cursor-pointer"
            >
              {`有 ${pendingNewReplyCount} 条新回复，点击加载`}
            </button>
            {liveTotalPages > page ? (
              <Link
                href={`/t/${encodeURIComponent(topicPublicId)}?page=${liveTotalPages}&pageSize=${pageSize}`}
                className="font-medium underline hover:opacity-80"
              >
                {`查看第 ${liveTotalPages} 页`}
              </Link>
            ) : null}
          </div>
        ) : null}

        {replies.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--hp-text-muted)]">
            暂无回复，欢迎发表第 #1 条回复参与讨论。
          </div>
        ) : (
          <div className="divide-y divide-[var(--hp-divider)]">
            {replies.map((reply) => {
              const isTopicAuthor =
                Boolean(topicAuthorUsername) && reply.author.username === topicAuthorUsername;
              const isEditingThis = activeReplyAction?.replyPublicId === reply.publicId;
              const authorLabel =
                reply.author.deleted || !reply.author.username
                  ? reply.author.displayName
                  : reply.author.username;

              return (
                <div
                  key={reply.publicId}
                  id={`reply-${reply.floor}`}
                  className={cn(
                    "px-4 py-3.5 transition-colors",
                    highlightFloor === reply.floor && "bg-[var(--hp-accent-soft)]/50"
                  )}
                >
                  <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--hp-text-muted)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <Avatar name={authorLabel} size="xs" />
                      {reply.author.deleted || !reply.author.username ? (
                        <span className="font-medium text-[var(--hp-text-secondary)]">
                          {reply.author.displayName}
                        </span>
                      ) : (
                        <Link
                          href={`/u/${encodeURIComponent(reply.author.username)}`}
                          className="font-semibold text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] hover:underline"
                        >
                          {reply.author.username}
                        </Link>
                      )}
                      {isTopicAuthor ? <Badge variant="accent">楼主</Badge> : null}
                      {reply.author.banned ? <Badge variant="danger">已封禁</Badge> : null}
                      <span>·</span>
                      <time dateTime={reply.createdAt} className="tabular-nums">
                        {formatDateTimeCn(reply.createdAt)}
                      </time>
                    </div>

                    <a
                      href={`#reply-${reply.floor}`}
                      onClick={() => setHighlightFloor(reply.floor)}
                      className="rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--hp-text-secondary)] tabular-nums no-underline hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
                    >
                      #{reply.floor}
                    </a>
                  </div>

                  <MarkdownContent html={reply.bodyHtml} className="pl-0 text-sm sm:pl-7" />

                  <div className="pl-0 sm:pl-7">
                    <AppendTimeline appends={reply.appends} />

                    {reply.status === "active" ? (
                      <div className="mt-2.5 flex flex-wrap items-center gap-3">
                        <UpvoteButton
                          targetType="reply"
                          targetPublicId={reply.publicId}
                          initialCount={reply.upvoteCount}
                          initialUpvoted={upvotedSet.has(reply.publicId)}
                          canVote={canReply}
                          isOwnContent={Boolean(viewerPublicId && viewerPublicId === reply.author.publicId)}
                        />

                        {canReply && !isLocked ? (
                          <button
                            type="button"
                            onClick={() => handleQuoteReply(reply.floor, reply.author.username)}
                            className="text-xs font-medium text-[var(--hp-text-muted)] hover:text-[var(--hp-accent)] cursor-pointer"
                          >
                            回复此楼
                          </button>
                        ) : null}

                        {viewerPublicId &&
                        viewerPublicId === reply.author.publicId &&
                        !isLocked ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveReplyAction(
                                  isEditingThis && activeReplyAction?.mode === "edit"
                                    ? null
                                    : {
                                        replyPublicId: reply.publicId,
                                        mode: "edit",
                                        draft: reply.bodyMarkdown,
                                        busy: false,
                                        error: null,
                                      }
                                )
                              }
                              className="text-xs text-[var(--hp-text-muted)] hover:text-[var(--hp-text-primary)] hover:underline cursor-pointer"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveReplyAction(
                                  isEditingThis && activeReplyAction?.mode === "append"
                                    ? null
                                    : {
                                        replyPublicId: reply.publicId,
                                        mode: "append",
                                        draft: "",
                                        busy: false,
                                        error: null,
                                      }
                                )
                              }
                              className="text-xs text-[var(--hp-text-muted)] hover:text-[var(--hp-text-primary)] hover:underline cursor-pointer"
                            >
                              补充说明
                            </button>
                            <button
                              type="button"
                              onClick={() => setWithdrawTargetId(reply.publicId)}
                              className="text-xs text-[var(--hp-error-fg)] hover:underline cursor-pointer"
                            >
                              撤回
                            </button>
                          </>
                        ) : null}
                      </div>
                    ) : null}

                    {isEditingThis && activeReplyAction ? (
                      <form
                        onSubmit={submitInlineReplyAction}
                        className="mt-2.5 space-y-2 rounded-[var(--hp-radius-md)] border border-[var(--hp-border-strong)] bg-[var(--hp-surface-sunken)] p-3 text-xs"
                      >
                        <div className="font-medium text-[var(--hp-text-primary)]">
                          {activeReplyAction.mode === "edit"
                            ? "限时编辑回复正文"
                            : "添加不可变补充内容（最多 2,000 字）"}
                        </div>
                        {activeReplyAction.error ? (
                          <Alert variant="error" className="text-xs">
                            {activeReplyAction.error}
                          </Alert>
                        ) : null}
                        <Textarea
                          rows={3}
                          required
                          value={activeReplyAction.draft}
                          onChange={(e) =>
                            setActiveReplyAction({ ...activeReplyAction, draft: e.target.value })
                          }
                          className="font-mono text-xs"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="xs"
                            onClick={() => setActiveReplyAction(null)}
                          >
                            取消
                          </Button>
                          <Button type="submit" size="xs" loading={activeReplyAction.busy}>
                            确认保存
                          </Button>
                        </div>
                      </form>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="p-4">
        {isLocked ? (
          <p className="text-xs text-[var(--hp-text-muted)]">
            该帖子已被锁定，暂停接收新回复。
          </p>
        ) : !canReply ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--hp-text-secondary)]">
              加入讨论：登录后即可发表回复、引用楼层并与社区成员互动。
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Link href="/login" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                立即登录
              </Link>
              <Link href="/register" className={cn(buttonVariants({ variant: "primary", size: "sm" }))}>
                注册账号
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleReplySubmit} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label htmlFor="reply-markdown" className="font-semibold text-[var(--hp-text-primary)]">
                {replyTarget ? "回复指定楼层" : "发表回复"}
                <span className="ml-2 font-normal text-[var(--hp-text-muted)]">
                  按 r 快速聚焦，支持 Markdown 代码块、@提及 与 #楼层引用
                </span>
              </label>

              {replyTarget ? (
                <Badge variant="accent" className="gap-2 py-1">
                  <span>
                    正在回复 #{replyTarget.floor}
                    {replyTarget.username ? ` @${replyTarget.username}` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="underline hover:opacity-80 cursor-pointer"
                  >
                    改为回复帖子
                  </button>
                </Badge>
              ) : null}
            </div>

            {error ? (
              <Alert variant="error" className="text-xs">
                {error}
              </Alert>
            ) : null}

            <Textarea
              ref={replyInputRef}
              id="reply-markdown"
              data-shortcut-reply
              rows={4}
              required
              value={bodyMarkdown}
              onChange={(e) => setBodyMarkdown(e.target.value)}
              placeholder={
                replyTarget
                  ? `回复 #${replyTarget.floor} 楼的观点...`
                  : "针对本帖发表你的见解（支持 GFM Markdown 代码块与安全图片）"
              }
              className="font-mono text-xs"
            />

            {autocompleteHint ? (
              <div className="flex flex-wrap items-center gap-1.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-2.5 py-1.5 text-xs">
                <span className="text-[var(--hp-text-muted)]">
                  {autocompleteHint.kind === "mention" ? "建议提及：" : "建议引用楼层："}
                </span>
                {autocompleteHint.items.map((item) => (
                  <Button
                    key={item}
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => applySuggestion(item)}
                  >
                    {autocompleteHint.kind === "mention" ? `@${item}` : `#${item}`}
                  </Button>
                ))}
              </div>
            ) : null}

            <ImageUploadZone onUploaded={handleImageUploaded} />

            <div className="flex justify-end">
              <Button type="submit" size="md" loading={submitting}>
                发送回复
              </Button>
            </div>
          </form>
        )}
      </Card>

      <ConfirmDialog
        open={withdrawTargetId !== null}
        onOpenChange={(next) => !next && setWithdrawTargetId(null)}
        title="确认撤回该条回复"
        description="仅在可配置编辑窗口内允许撤回；撤回后楼层编号将永久保留软删除占位。"
        confirmText="确认撤回"
        destructive
        loading={withdrawing}
        onConfirm={handleConfirmWithdrawReply}
      />
    </div>
  );
}
