import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { AdminConsoleClient } from "@/components/admin/AdminConsoleClient";
import { SiteShell } from "@/components/layout/SiteShell";
import { listEmailDomainAllowlist } from "@/modules/identity";
import { adminListPrivacyRequests, listJurisdictionPolicies } from "@/modules/legal";
import { adminListMerchantApplications } from "@/modules/merchant";
import {
  adminGetEditableConfigs,
  adminGetRegistrationOverview,
  adminListNodeModerators,
  adminListTaxonomy,
  getModerationDb,
} from "@/modules/moderation";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `超级管理员后台 — ${zhCN.site.name}`,
};

export default async function AdminPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const db = getDb();
  const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);

  if (access.auth.user.role !== "admin") {
    return (
      <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
        <section className="rounded border border-red-200 bg-white p-5 text-xs text-red-700 dark:border-red-900 dark:bg-neutral-900 dark:text-red-300">
          403 无权访问超级管理员后台（仅 Admin 角色可进入）。
        </section>
      </SiteShell>
    );
  }

  const modDb = getModerationDb();
  const actor = { accountId: access.auth.accountId, role: "admin" as const };

  const [
    taxonomy,
    moderatorBindings,
    regOverview,
    configs,
    emailAllowlist,
    jurisdictionPolicies,
    privacyRequests,
    merchantApplications,
  ] = await Promise.all([
    adminListTaxonomy(modDb, actor),
    adminListNodeModerators(modDb, actor),
    adminGetRegistrationOverview(modDb, actor),
    adminGetEditableConfigs(modDb, actor),
    listEmailDomainAllowlist(db, 30),
    listJurisdictionPolicies(db),
    adminListPrivacyRequests(db, 50),
    adminListMerchantApplications(db, 50),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            HelloPit 系统与社区治理后台（Admin）
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            所有管理与赋权操作均严格记录不可篡改 Moderation Log；手动 TL 覆盖受自动评估保护直至显式解除。
          </p>
        </header>

        <AdminConsoleClient
          initialTabs={taxonomy.tabs}
          initialNodes={taxonomy.nodes}
          initialModeratorBindings={moderatorBindings}
          initialRegistrationMode={regOverview.mode}
          initialInviteCodes={regOverview.inviteCodes}
          initialConfigs={configs}
          initialEmailAllowlist={emailAllowlist}
          initialJurisdictionPolicies={jurisdictionPolicies}
          initialPrivacyRequests={privacyRequests}
          initialMerchantApplications={merchantApplications}
        />
      </section>
    </SiteShell>
  );
}
