import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { AdminConsoleClient } from "@/components/admin/AdminConsoleClient";
import { AdminShell } from "@/components/admin/AdminShell";
import { SiteShell } from "@/components/layout/SiteShell";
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
        <section className="rounded-lg border border-red-200 bg-[var(--hp-surface)] p-5 text-xs text-red-700 dark:border-red-900 dark:text-red-300">
          403 无权访问超级管理员后台（仅授权管理员角色可进入）。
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
      <section
        id="admin-overview"
        className="space-y-4 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-5"
      >
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hp-border-soft)] pb-3">
          <div>
            <h1 className="text-base font-semibold text-[var(--hp-text)]">
              HelloPit 系统与社区治理控制台
            </h1>
            <p className="mt-1 text-xs text-[var(--hp-text-muted)]">
              独立后台空间：统一管理邮箱域名白名单、系统在线更新、商家认证与失联所有者恢复、地区准入、法律政策、隐私请求及交易治理，所有高敏操作强制审计留痕。
            </p>
          </div>
          <Link
            href="/admin/updates"
            className="hp-btn hp-btn-secondary hp-btn-sm"
          >
            系统更新中心 →
          </Link>
        </header>

        <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div className="rounded-md border border-[var(--hp-border-soft)] bg-[var(--hp-surface-subtle)] p-3">
            <dt className="text-[var(--hp-text-muted)]">启用邮箱白名单域名</dt>
            <dd className="mt-1 text-lg font-semibold text-[var(--hp-text)]">
              {emailAllowlist.totalEnabledCount}
            </dd>
          </div>
          <div className="rounded-md border border-[var(--hp-border-soft)] bg-[var(--hp-surface-subtle)] p-3">
            <dt className="text-[var(--hp-text-muted)]">待处理商家认证申请</dt>
            <dd className="mt-1 text-lg font-semibold text-[var(--hp-text)]">
              {pendingMerchantCount}
            </dd>
          </div>
          <div className="rounded-md border border-[var(--hp-border-soft)] bg-[var(--hp-surface-subtle)] p-3">
            <dt className="text-[var(--hp-text-muted)]">待处置隐私权利请求</dt>
            <dd className="mt-1 text-lg font-semibold text-[var(--hp-text)]">
              {pendingPrivacyCount}
            </dd>
          </div>
          <div className="rounded-md border border-[var(--hp-border-soft)] bg-[var(--hp-surface-subtle)] p-3">
            <dt className="text-[var(--hp-text-muted)]">待核查异常举报</dt>
            <dd className="mt-1 text-lg font-semibold text-[var(--hp-text)]">
              {pendingReportCount}
            </dd>
          </div>
        </dl>

        {emailAllowlist.totalEnabledCount === 0 ? (
          <div
            role="alert"
            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <strong>安装后待初始化提醒：</strong>当前中央邮箱域名白名单为空，普通用户注册、登录及发信处于受控关闭状态。请先在「密码重验证」确认管理员身份，再前往「<a href="#admin-email-allowlist" className="underline">中央邮箱域名白名单</a>」添加首个允许域名。
          </div>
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
      </section>
    </AdminShell>
  );
}
