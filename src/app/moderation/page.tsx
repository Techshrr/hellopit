import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { ModerationWorkbenchClient } from "@/components/moderation/ModerationWorkbenchClient";
import {
  getModerationDb,
  listModerationLogs,
  listReports,
} from "@/modules/moderation";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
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
  const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);
  const role = access.auth.user.role;

  if (role !== "moderator" && role !== "admin") {
    return (
      <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
        <section className="rounded border border-red-200 bg-white p-5 text-xs text-red-700 dark:border-red-900 dark:bg-neutral-900 dark:text-red-300">
          无权访问社区治理与审计页面（仅 Moderator 与 Admin 可见）。
        </section>
      </SiteShell>
    );
  }

  const actor = { accountId: access.auth.accountId, role };
  const [reportItems, logItems] = await Promise.all([
    listReports(getModerationDb(), actor, { limit: 50 }),
    listModerationLogs(getModerationDb(), actor, { limit: 50 }),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            社区治理与审计日志工作台
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            严格受节点级权限与角色等级边界约束；全部操作不可篡改记录至 Moderation Log。
          </p>
        </header>

        <ModerationWorkbenchClient initialReports={reportItems} initialLogs={logItems} />
      </section>
    </SiteShell>
  );
}
