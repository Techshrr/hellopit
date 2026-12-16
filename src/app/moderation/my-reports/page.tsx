import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  List,
  ListItem,
} from "@/components/ui";
import { cn } from "@/design-system";
import { getModerationDb, listMyReports } from "@/modules/moderation";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { formatDateTimeCn, formatModerationTargetType } from "@/shared/copy/labels";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `我的举报进度 — ${zhCN.site.name}`,
};

export default async function MyReportsPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const db = getDb();
  const [tabs, nodes, items] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listMyReports(getModerationDb(), access.auth.accountId, { limit: 100 }),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle as="h1" className="text-base">我的举报记录与受理进度</CardTitle>
            <CardDescription>
              仅展示您本人发起举报的公开受理状态与对外处置摘要；平台治理审核不构成现实合同裁判，亦不展示内部审核笔记或他人隐私资料。
            </CardDescription>
          </div>
          <Link href="/transactions" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
            返回交易列表
          </Link>
        </CardHeader>

        <CardContent className="p-0">
          {items.length === 0 ? (
            <div className="p-4">
              <EmptyState compact title="暂无举报记录" description="您尚未提交过任何社区或交易异常举报。" />
            </div>
          ) : (
            <List>
              {items.map((item) => (
                <ListItem key={item.publicId} className="space-y-1.5 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--hp-text-primary)]">
                        #{item.publicId}
                      </span>
                      <Badge variant="neutral">{item.reporterVisibleStatusLabel}</Badge>
                      {item.categoryLabel ? <Badge variant="warning">{item.categoryLabel}</Badge> : null}
                    </div>
                    <span className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
                      {`提交于 ${formatDateTimeCn(item.createdAt)} UTC`}
                    </span>
                  </div>

                  <div className="text-[var(--hp-text-secondary)]">
                    <span className="font-medium text-[var(--hp-text-primary)]">
                      {formatModerationTargetType(item.targetType)}
                    </span>{" "}
                    <span className="font-mono">{`#${item.targetPublicId}`}</span>
                    {item.relatedTopicPublicId ? (
                      <span className="ml-2">
                        关联主题：
                        <Link
                          href={`/t/${encodeURIComponent(item.relatedTopicPublicId)}`}
                          className="text-[var(--hp-accent)] hover:underline"
                        >
                          #{item.relatedTopicPublicId}
                        </Link>
                      </span>
                    ) : null}
                    {item.targetType === "trade_transaction" ? (
                      <span className="ml-2">
                        <Link
                          href={`/transactions/${encodeURIComponent(item.targetPublicId)}`}
                          className="text-[var(--hp-accent)] hover:underline"
                        >
                          查看交易详情
                        </Link>
                      </span>
                    ) : null}
                  </div>

                  <p className="text-[var(--hp-text-primary)]">{`举报描述：${item.reason}`}</p>
                  {item.publicSummary ? (
                    <p className="rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface-sunken)] px-2.5 py-1.5 text-[var(--hp-text-secondary)]">
                      {`公开进度/处理说明：${item.publicSummary}`}
                    </p>
                  ) : null}
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
      </Card>
    </SiteShell>
  );
}
