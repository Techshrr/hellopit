import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { MerchantDirectoryItem } from "@/components/business";
import { SiteShell } from "@/components/layout/SiteShell";
import { NewMerchantClient } from "@/components/merchant/NewMerchantClient";
import {
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  List,
} from "@/components/ui";
import { cn } from "@/design-system";
import { listMyMerchants } from "@/modules/merchant";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `商家入驻创建 — ${zhCN.site.name}`,
};

export default async function NewMerchantPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const db = getDb();
  const [tabs, nodes, myMerchants] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listMyMerchants(db, access.auth.accountId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-base">商家入驻与主体创建</CardTitle>
          <CardDescription>
            个人商家严格 1:1 绑定自然人身份（唯一性核验防重），企业商家支持所有者、交易管理员与资料编辑三层最小权限；商家认证与账户信任等级（Trust Level）相互独立。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <NewMerchantClient />

          {myMerchants.length > 0 ? (
            <div className="space-y-2.5 border-t border-[var(--hp-divider)] pt-4">
              <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">我关联的商家</h2>
              <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                {myMerchants.map((m) => (
                  <li key={m.publicId}>
                    <MerchantDirectoryItem
                      merchant={m}
                      action={
                        <Link
                          href={`/merchants/${encodeURIComponent(m.slug)}/manage`}
                          className={cn(buttonVariants({ variant: "outline", size: "xs" }))}
                        >
                          进入管理
                        </Link>
                      }
                    />
                  </li>
                ))}
              </List>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </SiteShell>
  );
}
