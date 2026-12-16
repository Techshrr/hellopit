import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { TradeTransactionCard } from "@/components/business";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
} from "@/components/ui";
import { cn } from "@/design-system";
import { listMyTradeTransactions } from "@/modules/marketplace";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `我的轻量交易记录 — ${zhCN.site.name}`,
};

export default async function TransactionsListPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const db = getDb();
  const [tabs, nodes, items] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listMyTradeTransactions(db, access.auth.accountId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle as="h1" className="text-base">我的轻量交易记录（Trade Transactions）</CardTitle>
            <CardDescription>
              仅双方参与主体及企业 Owner / Trade Manager 可查阅；Completed 仅代表双方确认完成，平台不提供担保。
            </CardDescription>
          </div>
          <Link href="/trade-intents" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            管理交易意向
          </Link>
        </CardHeader>

        <CardContent>
          {items.length === 0 ? (
            <EmptyState
              compact
              title="暂无正式交易记录"
              description="当任意交易意向被接受建单后，将在此生成对应的轻量交易记录工作台。"
              action={
                <Link href="/trade-intents" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                  查看交易意向
                </Link>
              }
            />
          ) : (
            <div className="space-y-3">
              {items.map((tx) => (
                <TradeTransactionCard key={tx.publicId} transaction={tx} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </SiteShell>
  );
}
