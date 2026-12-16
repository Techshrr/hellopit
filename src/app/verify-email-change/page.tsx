import type { Metadata } from "next";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { VerifyEmailChangePanel } from "@/components/auth/VerifyEmailChangePanel";
import { SiteShell } from "@/components/layout/SiteShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `确认更换绑定邮箱 — ${zhCN.site.name}`,
};

export default async function VerifyEmailChangePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const token = rawToken?.trim() || undefined;

  const db = getDb();
  const [tabs, nodes, viewer] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getVerifiedPublicViewer(),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer}>
      <Card variant="elevated" className="mx-auto max-w-md">
        <CardHeader className="border-b border-[var(--hp-divider)] pb-3">
          <CardTitle as="h1" className="text-base">确认更换绑定邮箱</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <VerifyEmailChangePanel token={token} />
        </CardContent>
      </Card>
    </SiteShell>
  );
}
