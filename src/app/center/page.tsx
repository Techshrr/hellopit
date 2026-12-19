import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell, Coins, FileText, Handshake, ReceiptText, Settings, Store, User } from "lucide-react";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { DailyCheckinCard } from "@/components/engagement/DailyCheckinCard";
import { SettingsPreferencesPanel } from "@/components/engagement/SettingsPreferencesPanel";
import { WorkspaceShell, type WorkspaceNavItem } from "@/components/layout/WorkspaceShell";
import { TradeStatusBadge, TradeTypeBadge } from "@/components/business";
import {
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  List,
  ListItem,
  RelativeTime,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui";
import { cn } from "@/design-system";
import { listPublicRepliesByAuthor, listTopics } from "@/modules/discussion";
import {
  getAccountCreditSummary,
  listBookmarkedTopics,
  listIgnoredTopics,
} from "@/modules/engagement";
import { listMyTradeIntents, listMyTradeTransactions } from "@/modules/marketplace";
import { listMyMerchants } from "@/modules/merchant";
import { getUnreadNotificationCount, listNotifications } from "@/modules/notification";
import { formatCreditReason, formatCreditSource, formatTradeIntentStatus } from "@/shared/copy/labels";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `个人中心 — ${zhCN.site.name}`,
  description: "统一管理您的发帖与回复、收藏内容、我的积分、通知提醒及交易协作记录。",
};

type CenterTabKey = "overview" | "posts" | "bookmarks" | "credits" | "notifications" | "trades";

const CENTER_NAV: WorkspaceNavItem[] = [
  { key: "overview", label: "我的概览", href: "/center" },
  { key: "posts", label: "我的帖子与回复", href: "/center?tab=posts" },
  { key: "bookmarks", label: "我的收藏与屏蔽", href: "/center?tab=bookmarks" },
  { key: "credits", label: "我的积分", href: "/center?tab=credits" },
  { key: "notifications", label: "消息通知", href: "/center?tab=notifications" },
  { key: "trades", label: "我的交易与商家", href: "/center?tab=trades" },
];

export default async function PersonalCenterPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string | string[] }>;
}) {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const params = await (searchParams ?? Promise.resolve({} as { tab?: string | string[] }));
  const rawTab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const activeTab: CenterTabKey =
    rawTab === "posts" ||
    rawTab === "bookmarks" ||
    rawTab === "credits" ||
    rawTab === "notifications" ||
    rawTab === "trades"
      ? rawTab
      : "overview";

  const db = getDb();
  const accountId = access.auth.accountId;

  const [
    myTopicsRes,
    myReplies,
    bookmarkedTopics,
    ignoredTopics,
    creditSummary,
    unreadCount,
    recentNotifications,
    myIntents,
    myTransactions,
    myMerchants,
  ] = await Promise.all([
    listTopics(db, { sort: "latest", authorAccountId: accountId, page: 1, pageSize: 20 }),
    listPublicRepliesByAuthor(db, accountId, 20),
    listBookmarkedTopics(db, accountId, 50),
    listIgnoredTopics(db, accountId, 50),
    getAccountCreditSummary(db, accountId, 30),
    getUnreadNotificationCount(db, accountId),
    listNotifications(db, accountId, { limit: 10 }),
    listMyTradeIntents(db, accountId, { scope: "all", limit: 30 }),
    listMyTradeTransactions(db, accountId),
    listMyMerchants(db, accountId),
  ]);

  return (
    <WorkspaceShell
      viewer={access.auth.user}
      title="个人中心"
      subtitle="管理您的社区动态、收藏、积分与交易协作事务。"
      navItems={CENTER_NAV}
      activeKey={activeTab}
      navFooter={
        <div className="space-y-1 px-1 text-xs">
          <Link
            href={`/u/${encodeURIComponent(access.auth.user.username)}`}
            className="flex items-center gap-2 rounded-[var(--hp-radius-md)] px-2.5 py-1.5 text-[var(--hp-text-secondary)] no-underline hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          >
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            <span>查看公开个人主页</span>
          </Link>
          <Link
            href="/settings"
            className="flex items-center gap-2 rounded-[var(--hp-radius-md)] px-2.5 py-1.5 text-[var(--hp-text-secondary)] no-underline hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)]"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span>前往账号设置</span>
          </Link>
        </div>
      }
    >
      {activeTab === "overview" ? (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold text-[var(--hp-text-primary)]">
              欢迎回来，{access.auth.user.username}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
              当前社区信任等级 {access.auth.user.trustLevel} 级 · 管理您的社区动态与个人数据
            </p>
          </div>

          <Card className="grid grid-cols-2 divide-y divide-[var(--hp-divider)] overflow-hidden sm:divide-y-0 sm:divide-x lg:grid-cols-4">
            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--hp-text-muted)]">
                <span>我的积分</span>
                <Coins className="h-3.5 w-3.5 text-[var(--hp-accent)]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 text-2xl font-semibold text-[var(--hp-text-primary)] tabular-nums">
                {creditSummary.totalCredit}
              </div>
              <Link href="/center?tab=credits" className="mt-1.5 inline-block text-xs text-[var(--hp-accent-fg)] hover:underline">
                查看明细 →
              </Link>
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--hp-text-muted)]">
                <span>未读通知</span>
                <Bell className="h-3.5 w-3.5 text-[var(--hp-accent)]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 text-2xl font-semibold text-[var(--hp-text-primary)] tabular-nums">
                {unreadCount}
              </div>
              <Link href="/notifications" className="mt-1.5 inline-block text-xs text-[var(--hp-accent-fg)] hover:underline">
                进入通知中心 →
              </Link>
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--hp-text-muted)]">
                <span>发帖 / 收藏</span>
                <FileText className="h-3.5 w-3.5 text-[var(--hp-accent)]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 text-2xl font-semibold text-[var(--hp-text-primary)] tabular-nums">
                {myTopicsRes.items.length} / {bookmarkedTopics.length}
              </div>
              <Link href="/center?tab=posts" className="mt-1.5 inline-block text-xs text-[var(--hp-accent-fg)] hover:underline">
                管理内容 →
              </Link>
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--hp-text-muted)]">
                <span>交易意向 / 记录</span>
                <Handshake className="h-3.5 w-3.5 text-[var(--hp-accent)]" aria-hidden="true" />
              </div>
              <div className="mt-1.5 text-2xl font-semibold text-[var(--hp-text-primary)] tabular-nums">
                {myIntents.length} / {myTransactions.length}
              </div>
              <Link href="/transactions" className="mt-1.5 inline-block text-xs text-[var(--hp-accent-fg)] hover:underline">
                查看交易 →
              </Link>
            </div>
          </Card>

          <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">每日签到</h2>
              <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
                每天签到领取积分奖励，持续积累社区活跃度。
              </p>
            </div>
            <div className="shrink-0">
              <DailyCheckinCard />
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-sm">最近发布的帖子</CardTitle>
                <Link href="/center?tab=posts" className="text-xs text-[var(--hp-accent-fg)] hover:underline">
                  全部 →
                </Link>
              </CardHeader>
              <CardContent className="p-0">
                {myTopicsRes.items.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      compact
                      title="暂无发帖"
                      description="发布您的第一篇技术分享或交易信息。"
                      action={
                        <Link href="/new" className={cn(buttonVariants({ variant: "primary", size: "xs" }))}>
                          发布第一篇帖子
                        </Link>
                      }
                    />
                  </div>
                ) : (
                  <List>
                    {myTopicsRes.items.slice(0, 5).map((t) => (
                      <ListItem key={t.publicId} className="flex items-center justify-between gap-2 text-xs">
                        <Link
                          href={`/t/${encodeURIComponent(t.publicId)}`}
                          className="truncate font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] no-underline"
                        >
                          {t.title}
                        </Link>
                        <span className="shrink-0 text-[var(--hp-text-muted)] tabular-nums">
                          {t.replyCount} 回复
                        </span>
                      </ListItem>
                    ))}
                  </List>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-sm">近期交易与商家</CardTitle>
                <Link href="/center?tab=trades" className="text-xs text-[var(--hp-accent-fg)] hover:underline">
                  管理 →
                </Link>
              </CardHeader>
              <CardContent className="p-0">
                {myTransactions.length === 0 && myMerchants.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      compact
                      title="暂无进行中交易"
                      description="您可以在交易区响应意向或入驻成为商家。"
                      action={
                        <Link href="/trade-intents" className={cn(buttonVariants({ variant: "secondary", size: "xs" }))}>
                          前往交易专区
                        </Link>
                      }
                    />
                  </div>
                ) : (
                  <List>
                    {myTransactions.slice(0, 4).map((tx) => (
                      <ListItem key={tx.publicId} className="flex items-center justify-between gap-2 text-xs">
                        <Link
                          href={`/transactions/${encodeURIComponent(tx.publicId)}`}
                          className="truncate font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] no-underline"
                        >
                          {tx.topicTitle}
                        </Link>
                        <TradeStatusBadge status={tx.status} />
                      </ListItem>
                    ))}
                    {myMerchants.slice(0, 2).map((m) => (
                      <ListItem key={m.publicId} className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--hp-text-primary)]">
                          <Store className="h-3.5 w-3.5 text-[var(--hp-accent)]" aria-hidden="true" />
                          <span>{m.displayName}</span>
                        </span>
                        <Link
                          href={`/merchants/${encodeURIComponent(m.slug)}/manage`}
                          className="text-[var(--hp-accent-fg)] hover:underline"
                        >
                          商家管理 →
                        </Link>
                      </ListItem>
                    ))}
                  </List>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {activeTab === "posts" ? (
        <div className="space-y-5">
          <div>
            <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">我的帖子与回复</h1>
            <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">查看您发布的全部公开讨论与回复记录。</p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{`我的帖子（${myTopicsRes.items.length}）`}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {myTopicsRes.items.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="暂无发布的帖子" description="去社区发一篇新帖开始交流吧。" />
                </div>
              ) : (
                <List>
                  {myTopicsRes.items.map((item) => (
                    <ListItem key={item.publicId} className="flex items-center justify-between gap-3 text-xs">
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
                        <div className="text-[var(--hp-text-muted)]">
                          {item.node.name} · <RelativeTime value={item.createdAt} />
                        </div>
                      </div>
                      <Badge variant="subtle" className="tabular-nums">
                        {item.replyCount} 回复
                      </Badge>
                    </ListItem>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{`我的回复（${myReplies.length}）`}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {myReplies.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="暂无回复记录" description="您还没有在帖子中发表过回复。" />
                </div>
              ) : (
                <List>
                  {myReplies.map((r) => (
                    <ListItem key={r.publicId} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2 text-[var(--hp-text-muted)]">
                        <Link
                          href={`/t/${encodeURIComponent(r.topic.publicId)}?floor=${r.floor}`}
                          className="truncate font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] hover:underline"
                        >
                          {r.topic.title} · #{r.floor}
                        </Link>
                        <RelativeTime value={r.createdAt} className="shrink-0" />
                      </div>
                      <p className="line-clamp-2 text-[var(--hp-text-secondary)]">{r.excerpt}</p>
                    </ListItem>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "bookmarks" ? (
        <div className="space-y-4">
          <div>
            <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">我的收藏与屏蔽</h1>
            <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">管理已收藏的帖子以及不再展示在信息流中的屏蔽内容。</p>
          </div>
          <SettingsPreferencesPanel
            initialBookmarks={bookmarkedTopics}
            initialIgnores={ignoredTopics}
          />
        </div>
      ) : null}

      {activeTab === "credits" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">我的积分</h1>
              <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
                日常签到与内容获赞积累社区积分 · {creditSummary.checkedInToday ? "今日已签到" : "今日尚未签到"}
              </p>
            </div>
            <Badge variant="neutral" size="md" className="font-semibold tabular-nums">
              {`总积分：${creditSummary.totalCredit}`}
            </Badge>
          </div>

          <Card>
            <CardContent className="pt-5">
              <DailyCheckinCard />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">积分明细</CardTitle>
            </CardHeader>
            <CardContent>
              {creditSummary.entries.length === 0 ? (
                <EmptyState compact title="暂无积分明细" description="每日签到或发布高质量内容即可获得积分。" />
              ) : (
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>原因</TableHead>
                      <TableHead>来源</TableHead>
                      <TableHead>变动</TableHead>
                      <TableHead>时间</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {creditSummary.entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell>{formatCreditReason(entry.reason)}</TableCell>
                        <TableCell className="text-[var(--hp-text-muted)]">
                          {formatCreditSource(entry.sourceType, entry.sourceId)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "font-mono font-medium tabular-nums",
                            entry.delta >= 0 ? "text-[var(--hp-success-fg)]" : "text-[var(--hp-warning-fg)]"
                          )}
                        >
                          {entry.delta > 0 ? `+${entry.delta}` : `${entry.delta}`}
                        </TableCell>
                        <TableCell className="text-[var(--hp-text-muted)] tabular-nums">
                          <RelativeTime value={entry.createdAt} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "notifications" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">消息通知</h1>
              <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">最近 10 条站内通知，含回复、赞同、交易与治理提醒。</p>
            </div>
            <Link href="/notifications" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
              打开完整通知列表
            </Link>
          </div>
          <Card>
            <CardContent className="p-0">
              {recentNotifications.items.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="暂无消息通知" description="收到新回复、赞同或交易进展时将在此通知。" />
                </div>
              ) : (
                <List>
                  {recentNotifications.items.map((n) => (
                    <ListItem key={n.publicId} className="flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-medium text-[var(--hp-text-primary)]">
                          {!n.readAt ? <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[var(--hp-accent)]" /> : null}
                          {n.title}
                        </div>
                        {n.excerpt ? <p className="truncate text-[var(--hp-text-muted)]">{n.excerpt}</p> : null}
                      </div>
                      <RelativeTime value={n.createdAt} className="shrink-0 text-[var(--hp-text-muted)]" />
                    </ListItem>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "trades" ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">我的交易与商家</h1>
              <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">查看您发起或收到的交易意向、进行中交易以及名下商家主体。</p>
            </div>
            <div className="flex gap-2">
              <Link href="/trade-intents" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                <Handshake className="h-3.5 w-3.5" aria-hidden="true" />
                <span>交易意向</span>
              </Link>
              <Link href="/transactions" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>全部交易记录</span>
              </Link>
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{`近期交易意向（${myIntents.length}）`}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {myIntents.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="暂无交易意向" description="在交易帖详情页点击「发起交易意向」即可在此追踪。" />
                </div>
              ) : (
                <List>
                  {myIntents.slice(0, 8).map((intent) => (
                    <ListItem key={intent.publicId} className="flex items-center justify-between gap-2 text-xs">
                      <Link
                        href={intent.transactionPublicId ? `/transactions/${encodeURIComponent(intent.transactionPublicId)}` : `/trade-intents?focus=${encodeURIComponent(intent.publicId)}`}
                        className="truncate font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent-fg)] no-underline"
                      >
                        {intent.topicTitle}
                      </Link>
                      <Badge variant="neutral">{formatTradeIntentStatus(intent.status)}</Badge>
                    </ListItem>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="text-sm">{`名下商家主体（${myMerchants.length}）`}</CardTitle>
              <Link href="/merchants/new" className={cn(buttonVariants({ variant: "outline", size: "xs" }))}>
                创建新商家
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {myMerchants.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="尚未创建商家主页" description="入驻认证后可直接代表商家身份发布交易信息。" />
                </div>
              ) : (
                <List>
                  {myMerchants.map((m) => (
                    <ListItem key={m.publicId} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--hp-text-primary)]">{m.displayName}</span>
                      <div className="flex gap-2">
                        <Link href={`/merchants/${encodeURIComponent(m.slug)}`} className="text-[var(--hp-text-muted)] hover:underline">
                          公开主页
                        </Link>
                        <Link href={`/merchants/${encodeURIComponent(m.slug)}/manage`} className="text-[var(--hp-accent-fg)] hover:underline">
                          进入管理
                        </Link>
                      </div>
                    </ListItem>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </WorkspaceShell>
  );
}
