import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { ProfileShell } from "@/components/layout/ProfileShell";
import { WorkspaceShell } from "@/components/layout/WorkspaceShell";
import { ModerationWorkbenchClient } from "@/components/moderation/ModerationWorkbenchClient";
import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { getModerationDb, listModerationLogs, listReports } from "@/modules/moderation";
import { listActiveNodes } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `社区治理审计台 — ${zhCN.site.name}`,
};

export default async function ModerationPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const db = getDb();
  const role = access.auth.user.role;

  if (role !== "moderator" && role !== "admin") {
    return (
      <ProfileShell viewer={access.auth.user}>
        <Alert variant="error" className="text-xs">
          无权访问社区治理与审计页面（仅版主与管理员可见）。
        </Alert>
      </ProfileShell>
    );
  }

  const actor = { accountId: access.auth.accountId, role };
  const [nodes, reportItems, logItems] = await Promise.all([
    listActiveNodes(db),
    listReports(getModerationDb(), actor, { limit: 50 }),
    listModerationLogs(getModerationDb(), actor, { limit: 50 }),
  ]);

  return (
    <WorkspaceShell
      viewer={access.auth.user}
      title="社区治理台"
      subtitle="查看版块举报受理队列与不可篡改审计日志。"
      activeKey="moderation"
      navItems={[
        { key: "moderation", label: "举报与审计队列", href: "/moderation" },
        { key: "my-reports", label: "我的举报记录", href: "/moderation/my-reports" },
        ...(role === "admin" ? [{ key: "admin", label: "超级管理员后台", href: "/admin" }] : []),
      ]}
    >
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-base">社区治理与审计日志工作台</CardTitle>
          <CardDescription>
            严格受版块权限与角色等级边界约束；全部操作不可篡改记录至治理审计日志。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ModerationWorkbenchClient
            initialReports={reportItems}
            initialLogs={logItems}
            nodes={nodes.map((n) => ({ slug: n.slug, name: n.name }))}
          />
        </CardContent>
      </Card>
    </WorkspaceShell>
  );
}
