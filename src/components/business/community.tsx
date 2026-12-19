import * as React from "react";
import Link from "next/link";
import { ShieldAlert, ShieldCheck, Store } from "lucide-react";
import { Avatar, Badge, Card, MarkdownRenderer, RelativeTime } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicReplyItem, TopicDetail, TopicListItem } from "@/modules/discussion";
import type { PublicAuthorSummary } from "@/modules/identity";
import { formatAccountRole, formatDateTimeCn, formatTradeKind, formatTradeTopicStatus, formatTrustLevelBadge } from "@/shared/copy/labels";

export function TrustLevelBadge({
  trustLevel,
  className,
}: {
  trustLevel: number;
  className?: string;
}) {
  const variant =
    trustLevel >= 5 ? "info" : trustLevel >= 3 ? "success" : trustLevel >= 1 ? "neutral" : "subtle";
  return (
    <Badge variant={variant} data-trust-level={trustLevel} className={cn("tabular-nums", className)}>
      {formatTrustLevelBadge(trustLevel)}
    </Badge>
  );
}

export function UserRoleBadge({
  role,
  className,
}: {
  role: string;
  className?: string;
}) {
  if (!role || role === "member") return null;
  const variant = role === "admin" ? "danger" : role === "moderator" ? "warning" : "neutral";
  return (
    <Badge variant={variant} className={className}>
      {role === "admin" ? <ShieldAlert className="h-3 w-3" aria-hidden="true" /> : <ShieldCheck className="h-3 w-3" aria-hidden="true" />}
      <span>{formatAccountRole(role)}</span>
    </Badge>
  );
}

export function UserIdentity({
  author,
  role,
  showTrustLevel = true,
  showAvatar = false,
  size = "sm",
  className,
}: {
  author: Pick<PublicAuthorSummary, "username" | "displayName" | "trustLevel" | "deleted" | "banned"> & { avatarUrl?: string | null };
  role?: string;
  showTrustLevel?: boolean;
  showAvatar?: boolean;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const displayName = author.deleted || !author.username ? author.displayName : author.username;
  const href = !author.deleted && author.username ? `/u/${encodeURIComponent(author.username)}` : null;

  return (
    <span className={cn("inline-flex items-center gap-1.5 flex-wrap", className)}>
      {showAvatar ? (
        <Avatar
          name={displayName}
          src={author.deleted ? null : author.avatarUrl}
          size={size === "xs" ? "xs" : "sm"}
        />
      ) : null}
      {href ? (
        <Link
          href={href}
          className="font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
        >
          {displayName}
        </Link>
      ) : (
        <span className="font-medium text-[var(--hp-text-muted)]">{displayName}</span>
      )}
      {role ? <UserRoleBadge role={role} /> : null}
      {showTrustLevel && !author.deleted ? <TrustLevelBadge trustLevel={author.trustLevel} /> : null}
      {author.banned ? <Badge variant="danger">已封禁</Badge> : null}
    </span>
  );
}

export function UserProfile({
  username,
  displayName,
  avatarUrl,
  trustLevel,
  role,
  creditTotal,
  createdAt,
  bio,
  banned = false,
  actions,
  className,
}: {
  username: string;
  displayName?: string;
  avatarUrl?: string | null;
  trustLevel: number;
  role: string;
  creditTotal?: number;
  createdAt?: string;
  bio?: string | null;
  banned?: boolean;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <Avatar name={displayName || username} src={avatarUrl} size="xl" />
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">
                {displayName || username}
              </h1>
              <span className="text-xs text-[var(--hp-text-muted)]">@{username}</span>
              <TrustLevelBadge trustLevel={trustLevel} />
              <UserRoleBadge role={role} />
              {banned ? <Badge variant="danger">已封禁</Badge> : null}
            </div>
            {bio ? <p className="text-[13px] text-[var(--hp-text-secondary)]">{bio}</p> : null}
            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--hp-text-muted)]">
              {typeof creditTotal === "number" ? (
                <span className="tabular-nums">总积分：{creditTotal}</span>
              ) : null}
              {createdAt ? <span>加入于 {formatDateTimeCn(createdAt)}</span> : null}
            </div>
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </Card>
  );
}

export function TopicItem({
  item,
  showNodeBadge = true,
  className,
}: {
  item: TopicListItem;
  showNodeBadge?: boolean;
  className?: string;
}) {
  const authorName =
    item.author.deleted || !item.author.username ? item.author.displayName : item.author.username;

  return (
    <article
      data-topic-row
      tabIndex={-1}
      className={cn(
        "group flex items-center justify-between gap-3 px-4 py-2.5 outline-none hover:bg-[var(--hp-surface-hover)]/65 focus:bg-[var(--hp-surface-hover)]/80",
        className
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Avatar
          name={authorName}
          src={item.author.deleted ? null : item.author.avatarUrl}
          size="md"
          className="mt-0.5 hidden sm:inline-flex"
        />

        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className="flex flex-wrap items-center gap-1.5 text-[15px] font-medium leading-snug text-[var(--hp-text-primary)]">
            {item.isPinned && (!showNodeBadge || item.pinScope === "global") ? (
              <Badge variant="info">置顶</Badge>
            ) : null}
            <Link
              href={`/t/${item.publicId}`}
              className="line-clamp-2 sm:truncate text-[var(--hp-text-primary)] group-hover:text-[var(--hp-accent-fg)] hover:text-[var(--hp-accent-fg)] no-underline"
            >
              {item.title}
            </Link>
            {item.trade && item.trade.tradeStatus !== "Active" ? (
              <Badge variant={item.trade.tradeStatus === "Disputed" ? "danger" : "neutral"}>
                {formatTradeTopicStatus(item.trade.tradeStatus)}
              </Badge>
            ) : null}
            {item.isLocked ? <Badge variant="subtle">已锁定</Badge> : null}
          </h2>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--hp-text-muted)]">
            {item.trade ? (
              <Badge variant="trade">{formatTradeKind(item.trade.tradeKind)}</Badge>
            ) : null}
            {showNodeBadge ? (
              <Link
                href={`/n/${item.node.slug}`}
                className="rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface-sunken)] px-2 py-0.5 text-xs font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline"
              >
                {item.node.name}
              </Link>
            ) : null}

            {!item.author.deleted && item.author.username ? (
              <Link
                href={`/u/${encodeURIComponent(item.author.username)}`}
                className="font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline"
              >
                {item.author.username}
              </Link>
            ) : (
              <span>{item.author.displayName}</span>
            )}

            {item.merchant ? (
              <Link
                href={`/merchants/${encodeURIComponent(item.merchant.slug)}`}
                className="inline-flex items-center gap-1 font-medium text-[var(--hp-success-fg)] hover:underline no-underline"
                title={item.merchant.merchantType === "business" ? "已认证企业商家" : "已认证个人商家"}
              >
                <Store className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{item.merchant.displayName}</span>
              </Link>
            ) : null}

            <span aria-hidden="true">·</span>
            <RelativeTime value={item.lastActiveAt} />

            {item.upvoteCount > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">赞 {item.upvoteCount}</span>
              </>
            ) : null}

            {item.trade ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[var(--hp-warning-fg)] tabular-nums">
                  {item.trade.isNegotiable
                    ? "价格面议"
                    : item.trade.priceAmount && item.trade.currency
                      ? `${item.trade.currency} ${item.trade.priceAmount}`
                      : "交易详情见内"}
                </span>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <Link
        href={`/t/${item.publicId}`}
        aria-label={`共 ${item.replyCount} 条回复`}
        className="shrink-0 rounded-full border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-2.5 py-0.5 text-xs font-medium text-[var(--hp-text-secondary)] tabular-nums transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)] no-underline"
      >
        {item.replyCount}
      </Link>
    </article>
  );
}

export function TopicHeader({
  topic,
  actions,
  className,
}: {
  topic: Pick<
    TopicDetail,
    | "publicId"
    | "title"
    | "isPinned"
    | "isLocked"
    | "isSunk"
    | "createdAt"
    | "lastActiveAt"
    | "replyCount"
    | "author"
    | "merchant"
    | "node"
  >;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("border-b border-[var(--hp-divider)] px-5 py-4 space-y-2.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--hp-text-muted)]">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/n/${topic.node.slug}`}
            className="rounded-[var(--hp-radius-sm)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-2 py-0.5 font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline"
          >
            {topic.node.name}
          </Link>
          {topic.node.isTradeEnabled ? <Badge variant="trade">交易版块</Badge> : null}
          {topic.isPinned ? <Badge variant="info">置顶</Badge> : null}
          {topic.isLocked ? <Badge variant="subtle">已锁定</Badge> : null}
          {topic.isSunk ? <Badge variant="subtle">已沉底</Badge> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      <h1 className="text-xl sm:text-2xl font-semibold leading-tight tracking-tight text-[var(--hp-text-primary)]">
        {topic.title}
      </h1>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--hp-text-muted)]">
        {topic.merchant ? (
          <Link
            href={`/merchants/${encodeURIComponent(topic.merchant.slug)}`}
            className="inline-flex items-center gap-1 rounded-[var(--hp-radius-sm)] border border-[var(--hp-success-border)] bg-[var(--hp-success-bg)] px-2 py-0.5 font-medium text-[var(--hp-success-fg)] no-underline"
          >
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{topic.merchant.displayName}</span>
            <span>· {topic.merchant.merchantType === "business" ? "认证企业" : "认证商家"}</span>
          </Link>
        ) : null}
        <UserIdentity author={topic.author} showAvatar size="xs" />
        <RelativeTime value={topic.createdAt} prefix="发布于 " />
        <span className="tabular-nums">回复 {topic.replyCount}</span>
      </div>
    </header>
  );
}

export function ReplyItem({
  reply,
  isHighlighted = false,
  isOp = false,
  actions,
  footer,
  onQuoteRefClick,
  className,
}: {
  reply: PublicReplyItem;
  isHighlighted?: boolean;
  isOp?: boolean;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  onQuoteRefClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  className?: string;
}) {
  const isWithdrawn = reply.status === "withdrawn" || reply.status === "deleted";

  return (
    <article
      id={`reply-${reply.floor}`}
      data-reply-floor={reply.floor}
      className={cn(
        "px-5 py-4 transition-colors",
        isHighlighted && "bg-[var(--hp-accent-soft)]/50",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--hp-text-muted)]">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`#reply-${reply.floor}`}
            className="rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface-sunken)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--hp-text-secondary)] tabular-nums no-underline hover:text-[var(--hp-text-primary)]"
          >
            #{reply.floor}
          </a>
          <UserIdentity author={reply.author} showAvatar size="xs" />
          {isOp ? <Badge variant="info">楼主</Badge> : null}
          <RelativeTime value={reply.createdAt} />
          {reply.editedAt ? <span className="text-xs">(已编辑)</span> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
      </div>

      <div
        onClick={onQuoteRefClick}
        className={cn("mt-2.5", isWithdrawn && "italic text-[var(--hp-text-muted)]")}
      >
        <MarkdownRenderer html={reply.bodyHtml} />
      </div>

      {footer}
    </article>
  );
}

export function CommentThread({
  children,
  header,
  empty,
  className,
}: {
  children?: React.ReactNode;
  header?: React.ReactNode;
  empty?: React.ReactNode;
  className?: string;
}) {
  const hasChildren = React.Children.count(children) > 0;
  return (
    <section
      className={cn(
        "rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] overflow-hidden",
        className
      )}
    >
      {header ? (
        <div className="border-b border-[var(--hp-divider)] px-5 py-3">{header}</div>
      ) : null}
      {hasChildren ? (
        <div className="divide-y divide-[var(--hp-divider)]">{children}</div>
      ) : (
        empty ?? (
          <div className="px-5 py-8 text-center text-xs text-[var(--hp-text-muted)]">
            暂无回复，欢迎参与讨论。
          </div>
        )
      )}
    </section>
  );
}
