import type { Metadata } from "next";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { VerifyEmailPanel } from "@/components/auth/VerifyEmailPanel";
import { SiteShell } from "@/components/layout/SiteShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.verifyTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.verifyDesc,
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const token = rawToken?.trim() || undefined;

  const db = getDb();
  const [tabs, nodes, access] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
  ]);

  const publicViewer = access.state === "verified" ? access.auth.user : null;

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={publicViewer}>
      <Card variant="elevated" className="mx-auto max-w-md">
        <CardHeader className="border-b border-[var(--hp-divider)] pb-3">
          <CardTitle as="h1" className="text-base">{zhCN.auth.verifyTitle}</CardTitle>
          <CardDescription>{zhCN.auth.verifyDesc}</CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <VerifyEmailPanel token={token} viewerState={access.state} />
        </CardContent>
      </Card>
    </SiteShell>
  );
}
