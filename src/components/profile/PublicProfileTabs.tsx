"use client";

import Link from "next/link";
import { useState } from "react";
import { MessageSquare, Store, FileText } from "lucide-react";
import { MerchantStatusBadge, TradeTypeBadge } from "@/components/business";
import { Badge, Card, EmptyState, List, ListItem } from "@/components/ui";
import { cn } from "@/design-system";
import type { AuthorPublicReplySummary, TopicListItem } from "@/modules/discussion";
import type { MerchantOperatingStatus, MerchantType, PublicMerchantBadgeSummary } from "@/modules/merchant";
import { formatDateTimeCn, formatMerchantType, formatTradeTopicStatus } from "@/shared/copy/labels";
import { formatRelativeTimeCn } from "@/shared/copy/time";

export type PublicProfileTabKey = "topics" | "replies" | "merchants";

export interface PublicProfileTabsProps {
  username: string;
  isOwnProfile: boolean;
  initialTab?: PublicProfileTabKey;
  topics: TopicListItem[];
  replies: AuthorPublicReplySummary[];
  merchants: Array<PublicMerchantBadgeSummary & { bio: string; verifiedAt: string | null }>;
}

export function PublicProfileTabs({
  isOwnProfile,
  initialTab = "topics",
  topics,
  replies,
  merchants,
}: PublicProfileTabsProps) {
  const [activeTab, setActiveTab] = useState<PublicProfileTabKey>(initialTab);

  const tabs: Array<{ key: PublicProfileTabKey; label: string; count: number; icon: typeof FileText }> = [
    { key: "topics", label: "发布的帖子", count: topics.length, icon: FileText },
    { key: "replies", label: "公开回复", count: replies.length, icon: MessageSquare },
    { key: "merchants", label: "商家身份与信誉", count: merchants.length, icon: Store },
  ];

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="个人主页内容分类"
        className="flex flex-wrap items-center gap-1 border-b border-[var(--hp-divider)] pb-2"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[var(--hp-radius-md)] px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer",
                selected
                  ? "bg-[var(--hp-accent-soft)] text-[var(--hp-accent-fg)] font-semibold"
                  : "text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
              <span className="rounded-full bg-[var(--hp-surface)] px-1.5 py-0.5 text-xs text-[var(--hp-text-muted)] tabular-nums">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {activeTab === "topics" ? (
        <Card>
          {topics.length === 0 ? (
            <div className="p-6">
              <EmptyState
                compact
                title="暂无公开发布的帖子"
                description={
                  isOwnProfile
                    ? "您还没有发布过公开帖子，去社区参与分享与讨论吧。"
                    : "该成员暂未在社区公开发布帖子。"
                }
              />
            </div>
          ) : (
            <List>
              {topics.map((item) => (
                <ListItem
                  key={item.publicId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.trade ? <TradeTypeBadge kind={item.trade.tradeKind} /> : null}
                      <Link
                        href={`/t/${encodeURIComponent(item.publicId)}`}
                        className="text-sm font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] no-underline"
                      >
                        {item.title}
                      </Link>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--hp-text-muted)]">
                      <Link
                        href={`/n/${encodeURIComponent(item.node.slug)}`}
                        className="rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface-sunken)] px-2 py-0.5 text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline"
                      >
                        {item.node.name}
                      </Link>
                      {item.trade ? <span>· {formatTradeTopicStatus(item.trade.tradeStatus)}</span> : null}
                      <span>·</span>
                      <time dateTime={item.createdAt} title={formatDateTimeCn(item.createdAt)}>
                        {formatRelativeTimeCn(item.createdAt)}
                      </time>
                    </div>
                  </div>
                  <Badge variant="subtle" className="shrink-0 tabular-nums">
                    {item.replyCount} 回复
                  </Badge>
                </ListItem>
              ))}
            </List>
          )}
        </Card>
      ) : null}

      {activeTab === "replies" ? (
        <Card>
          {replies.length === 0 ? (
            <div className="p-6">
              <EmptyState
                compact
                title="暂无公开回复记录"
                description={
                  isOwnProfile ? "您还没有发表过公开回复。" : "该成员近期暂无公开回复。"
                }
              />
            </div>
          ) : (
            <List>
              {replies.map((reply) => (
                <ListItem key={reply.publicId} className="space-y-1.5 px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--hp-text-muted)]">
                    <div className="min-w-0 truncate">
                      <span>回复于 </span>
                      <Link
                        href={`/t/${encodeURIComponent(reply.topic.publicId)}?floor=${reply.floor}`}
                        className="font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] hover:underline"
                      >
                        {reply.topic.title}
                      </Link>
                      <span className="ml-1.5">#{reply.floor}</span>
                    </div>
                    <time
                      dateTime={reply.createdAt}
                      title={formatDateTimeCn(reply.createdAt)}
                      className="shrink-0 tabular-nums"
                    >
                      {formatRelativeTimeCn(reply.createdAt)}
                    </time>
                  </div>
                  <p className="line-clamp-2 leading-relaxed text-[var(--hp-text-secondary)]">
                    {reply.excerpt || "（图片或富文本回复）"}
                  </p>
                </ListItem>
              ))}
            </List>
          )}
        </Card>
      ) : null}

      {activeTab === "merchants" ? (
        <Card>
          {merchants.length === 0 ? (
            <div className="p-6">
              <EmptyState
                compact
                title="暂无公开认证商家"
                description={
                  isOwnProfile
                    ? "您尚未绑定或通过认证成为公开商家；如有商业服务需要，可前往商家中心提交入驻认证。"
                    : "该成员名下暂未关联通过公开核验的商家主页。"
                }
              />
            </div>
          ) : (
            <List>
              {merchants.map((merchant) => (
                <ListItem
                  key={merchant.publicId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/merchants/${encodeURIComponent(merchant.slug)}`}
                        className="text-sm font-semibold text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] no-underline"
                      >
                        {merchant.displayName}
                      </Link>
                      <Badge variant="outline">{formatMerchantType(merchant.merchantType as MerchantType)}</Badge>
                      <MerchantStatusBadge status={merchant.operatingStatus as MerchantOperatingStatus} />
                    </div>
                    {merchant.bio ? (
                      <p className="line-clamp-2 text-[var(--hp-text-secondary)]">{merchant.bio}</p>
                    ) : null}
                  </div>
                  <Link
                    href={`/merchants/${encodeURIComponent(merchant.slug)}`}
                    className="shrink-0 font-medium text-[var(--hp-accent-fg)] hover:underline"
                  >
                    查看商号与评价 →
                  </Link>
                </ListItem>
              ))}
            </List>
          )}
        </Card>
      ) : null}
    </div>
  );
}
