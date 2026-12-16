import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { AdminConsoleClient } from "@/components/admin/AdminConsoleClient";
import { AdminShell } from "@/components/admin/AdminShell";
import { StatisticsPanel } from "@/components/business";
import { SiteShell } from "@/components/layout/SiteShell";
import { Alert, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/design-system";
import {
  getIdentityDeps,
  isSessionReauthenticated,
  listEmailDomainAllowlist,
} from "@/modules/identity";
import {
  adminListPrivacyRequests,
  listJurisdictionPolicies,
  listPublicLegalDocuments,
} from "@/modules/legal";
import { adminListGovernanceTradeReviews } from "@/modules/marketplace";
import { adminListMerchantApplications } from "@/modules/merchant";
import {
  adminGetEditableConfigs,
  adminGetRegistrationOverview,
  adminListNodeModerators,
  adminListTaxonomy,
  getModerationDb,
  listModerationLogs,
  listReports,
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
    redirect("/admin/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const db = getDb();

  if (access.auth.user.role !== "admin") {
    const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);
    return (
      <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
        <Alert variant="error" className="text-xs">
          403 无权访问超级管理员后台（仅授权管理员角色可进入）。
        </Alert>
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
    reauthenticated,
    legalDocuments,
    reports,
    governanceReviews,
    moderationLogs,
  ] = await Promise.all([
    adminListTaxonomy(modDb, actor),
    adminListNodeModerators(modDb, actor),
    adminGetRegistrationOverview(modDb, actor),
    adminGetEditableConfigs(modDb, actor),
    listEmailDomainAllowlist(db, 30),
    listJurisdictionPolicies(db),
    adminListPrivacyRequests(db, 50),
    adminListMerchantApplications(db, 50),
    isSessionReauthenticated(getIdentityDeps(), access.auth.sessionPublicId),
    listPublicLegalDocuments(db, { locale: "zh-CN" }),
    listReports(modDb, actor, { limit: 50 }),
    adminListGovernanceTradeReviews(db, 30),
    listModerationLogs(modDb, actor, { limit: 50 }),
  ]);

  const pendingMerchantCount = merchantApplications.filter((app) =>
    ["Submitted", "UnderReview", "NeedsInformation", "submitted", "under_review", "needs_information"].includes(
      app.status
    )
  ).length;
  const pendingPrivacyCount = privacyRequests.filter((req) =>
    ["pending_verification", "queued", "submitted", "in_progress", "processing"].includes(req.status)
  ).length;
  const pendingReportCount = reports.filter((r) =>
    ["open", "pending", "under_review", "investigating", "needs_info"].includes(r.status)
  ).length;

  return (
    <AdminShell viewer={access.auth.user} activePath="/admin">
      <Card id="admin-overview">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle as="h1" className="text-base">HelloPit 系统与社区治理控制台</CardTitle>
            <CardDescription>
              独立后台空间：统一管理邮箱域名白名单、系统在线更新、商家认证与失联所有者恢复、地区准入、法律政策、隐私请求及交易治理，所有高敏操作强制审计留痕。
            </CardDescription>
          </div>
          <Link href="/admin/updates" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
            系统更新中心 →
          </Link>
        </CardHeader>

        <CardContent className="space-y-4">
          <StatisticsPanel
            items={[
              { label: "启用邮箱白名单域名", value: emailAllowlist.totalEnabledCount },
              { label: "待处理商家认证申请", value: pendingMerchantCount },
              { label: "待处置隐私权利请求", value: pendingPrivacyCount },
              { label: "待核查异常举报", value: pendingReportCount },
            ]}
          />

          {emailAllowlist.totalEnabledCount === 0 ? (
            <Alert variant="warning" className="text-xs">
              <strong>安装后待初始化提醒：</strong>
              当前中央邮箱域名白名单为空，普通用户注册、登录及发信处于受控关闭状态。请先在「密码重验证」确认管理员身份，再前往「
              <a href="#admin-email-allowlist" className="underline">
                中央邮箱域名白名单
              </a>
              」添加首个允许域名。
            </Alert>
          ) : null}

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
            initialReauthenticated={reauthenticated}
            initialLegalDocuments={legalDocuments}
            initialReports={reports}
            initialReviews={governanceReviews}
            initialModerationLogs={moderationLogs}
          />
        </CardContent>
      </Card>
    </AdminShell>
  );
}
