import Link from "next/link";
import type { Metadata } from "next";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  List,
  ListItem,
} from "@/components/ui";
import { cn } from "@/design-system";
import { listPublicLegalDocuments } from "@/modules/legal";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { formatLegalScope } from "@/shared/copy/labels";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `法律政策与合规中心 — ${zhCN.site.name}`,
};

export default async function LegalIndexPage() {
  const db = getDb();
  const [tabs, nodes, access, locale] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
    getServerLocale(),
  ]);

  const documents = await listPublicLegalDocuments(db, {
    locale,
    accountId: access.state === "verified" ? access.auth.accountId : null,
  });

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
    >
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle as="h1" className="text-base">HelloPit 法律政策与规则中心</CardTitle>
            <CardDescription>
              全部政策采用不可变版本号与内容哈希发布；工程模板占位内容将由执业法务审定后正式发布。
            </CardDescription>
          </div>
          <Link
            href="/legal/privacy-requests"
            className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
          >
            隐私权利请求与数据导出入口
          </Link>
        </CardHeader>

        <CardContent className="p-0">
          <List>
            {documents.map((doc) => (
              <ListItem key={doc.slug} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/legal/${doc.slug}`}
                      className="font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
                    >
                      {doc.activeVersion?.title ?? doc.defaultTitleZhCn}
                    </Link>
                    {doc.activeVersion?.isMajorRevision ? (
                      <Badge variant="warning">重大修订</Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-[var(--hp-text-muted)]">
                    当前版本：{doc.activeVersion?.version ?? "未发布"} · 适用范围：{formatLegalScope(doc.requiredAtScope)}
                  </div>
                </div>
                <Link
                  href={`/legal/${doc.slug}`}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  阅读全文
                </Link>
              </ListItem>
            ))}
          </List>
        </CardContent>
      </Card>
    </SiteShell>
  );
}
