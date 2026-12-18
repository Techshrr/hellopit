import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { DocsShell } from "@/components/layout/DocsShell";
import {
  Alert,
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
} from "@/components/ui";
import { cn } from "@/design-system";
import {
  getModerationDb,
  listPublicRulings,
  PUBLIC_RULING_ACTION_LABELS,
  PUBLIC_RULING_ACTIONS,
} from "@/modules/moderation";
import { formatExactTimeTitleCn, formatRelativeTimeCn } from "@/shared/copy/time";
import { zhCN } from "@/shared/copy/zh-CN";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `处罚公示 — ${zhCN.site.name}`,
  description: "HelloPit 公开社区治理与处罚公示记录（只追加、不可篡改且经隐私脱敏）。",
};

const QUICK_FILTER_ACTIONS = [
  { value: "", label: "全部记录" },
  { value: "topic_sink", label: PUBLIC_RULING_ACTION_LABELS.topic_sink },
  { value: "topic_hide", label: PUBLIC_RULING_ACTION_LABELS.topic_hide },
  { value: "reply_hide", label: PUBLIC_RULING_ACTION_LABELS.reply_hide },
  { value: "account_mute", label: PUBLIC_RULING_ACTION_LABELS.account_mute },
  { value: "account_ban_permanent", label: PUBLIC_RULING_ACTION_LABELS.account_ban_permanent },
  { value: "trade_dispute_freeze", label: PUBLIC_RULING_ACTION_LABELS.trade_dispute_freeze },
] as const;

export default async function RulingPage(props: {
  searchParams: Promise<{ action?: string; page?: string }>;
}) {
  const [viewer, searchParams] = await Promise.all([
    getVerifiedPublicViewer(),
    props.searchParams,
  ]);

  const rawAction = searchParams.action?.trim() ?? "";
  const page = Math.max(1, Number(searchParams.page ?? "1") || 1);

  const result = await listPublicRulings(getModerationDb(), {
    action: rawAction || undefined,
    page,
    pageSize: 20,
  });

  const actionHref = (nextAction: string, nextPage = 1) => {
    const params = new URLSearchParams();
    if (nextAction) params.set("action", nextAction);
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    return qs ? `/ruling?${qs}` : "/ruling";
  };

  return (
    <DocsShell viewer={viewer} section="ruling">
      <div className="mx-auto max-w-4xl space-y-5">
        <Card>
          <CardHeader className="border-b border-[var(--hp-divider)] px-6 py-5">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[var(--hp-accent)]" aria-hidden="true" />
              <CardTitle as="h1" className="text-xl">
                处罚公示
              </CardTitle>
              <Badge variant="outline">公开透明</Badge>
            </div>
            <CardDescription className="text-sm">
              按时间倒序公开展示社区治理与处罚记录（仅追加、不可篡改，已自动隐去成员真实身份及敏感联系方式）。
            </CardDescription>

            <Alert variant="info" className="mt-3 text-xs leading-relaxed">
              每条记录均直接同源于站内不可篡改审计日志，仅供公众监督与治理复核；内部运维配置变更与未公开隐私处理不在此列。若您对相关处置存在异议，请通过
              <Link href="/moderation/my-reports" className="mx-1 underline">
                我的举报与申诉
              </Link>
              或
              <Link href="/legal/privacy-requests" className="mx-1 underline">
                隐私权利入口
              </Link>
              提交复核说明。
            </Alert>

            <div className="flex flex-wrap gap-1.5 pt-3">
              {QUICK_FILTER_ACTIONS.map((filter) => {
                const active = rawAction === filter.value;
                return (
                  <Link
                    key={filter.value || "all"}
                    href={actionHref(filter.value)}
                    className={cn(
                      buttonVariants({
                        variant: active ? "primary" : "secondary",
                        size: "sm",
                      }),
                      "h-7 px-2.5 text-xs"
                    )}
                  >
                    {filter.label}
                  </Link>
                );
              })}
            </div>
          </CardHeader>

          <CardContent className="p-0">
            {result.items.length === 0 ? (
              <div className="px-6 py-10">
                <EmptyState
                  title="暂无符合条件的公示记录"
                  description={
                    rawAction
                      ? "当前筛选类型下还没有公开治理记录，可切换至「全部记录」查看。"
                      : "目前社区运行良好，暂未产生公开处罚记录。"
                  }
                  action={
                    rawAction ? (
                      <Link
                        href="/ruling"
                        className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
                      >
                        查看全部记录
                      </Link>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--hp-divider)]">
                {result.items.map((item) => (
                  <li key={item.publicId} className="space-y-2 px-6 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            item.action === "account_ban_permanent" ||
                            item.action === "legal_purge_topic" ||
                            item.action === "legal_purge_reply"
                              ? "error"
                              : item.action === "trade_dispute_freeze" ||
                                  item.action === "account_mute" ||
                                  item.action === "merchant_suspend_from_transaction_report"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {item.actionLabel}
                        </Badge>
                        <span className="text-xs text-[var(--hp-text-secondary)]">
                          {item.targetTypeLabel}
                          {item.targetRef !== "已匿名处理" ? (
                            <span className="ml-1 font-mono text-[var(--hp-text-muted)]">
                              #{item.targetRef}
                            </span>
                          ) : null}
                        </span>
                        {item.nodeName ? (
                          <Badge variant="outline">{item.nodeName}</Badge>
                        ) : null}
                      </div>
                      <time
                        dateTime={item.createdAt}
                        title={formatExactTimeTitleCn(item.createdAt)}
                        className="text-xs text-[var(--hp-text-muted)] tabular-nums"
                      >
                        {formatRelativeTimeCn(item.createdAt)}
                      </time>
                    </div>

                    <p className="text-sm leading-6 text-[var(--hp-text-primary)]">
                      {item.reasonSummary}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--hp-text-muted)]">
                      <span>执行角色：{item.actorRoleLabel}</span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono">单号 {item.publicId}</span>
                        <Link
                          href="/moderation/my-reports"
                          className="text-[var(--hp-accent)] hover:underline"
                        >
                          申诉与反馈
                        </Link>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {result.totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-[var(--hp-divider)] px-6 py-3.5 text-xs text-[var(--hp-text-muted)]">
                <span>
                  第 {result.page} / {result.totalPages} 页（共 {result.total} 条）
                </span>
                <div className="flex items-center gap-2">
                  {result.page > 1 ? (
                    <Link
                      href={actionHref(rawAction, result.page - 1)}
                      className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "h-7 px-2.5 text-xs")}
                    >
                      上一页
                    </Link>
                  ) : null}
                  {result.page < result.totalPages ? (
                    <Link
                      href={actionHref(rawAction, result.page + 1)}
                      className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "h-7 px-2.5 text-xs")}
                    >
                      下一页
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="px-6 py-4 text-xs leading-relaxed text-[var(--hp-text-muted)]">
          当前公示覆盖 {PUBLIC_RULING_ACTIONS.length} 类直接影响社区秩序与账号权限的治理动作。更多规则详见
          <Link href="/help#anti-flood" className="mx-1 text-[var(--hp-accent)] hover:underline">
            防灌水与 AI 内容规范
          </Link>
          及
          <Link href="/legal/content-reporting-policy" className="mx-1 text-[var(--hp-accent)] hover:underline">
            内容举报与处理政策
          </Link>
          。
        </Card>
      </div>
    </DocsShell>
  );
}
