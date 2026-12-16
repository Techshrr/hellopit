import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import {
  ArrowUpCircle,
  Layers,
  LayoutDashboard,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { AdminConsoleClient } from "@/components/admin/AdminConsoleClient";
import { AdminShell } from "@/components/admin/AdminShell";
import { ADMIN_SECTIONS, parseAdminSection, type AdminSectionMeta } from "@/components/admin/admin-sections";
import { StatisticsPanel } from "@/components/business";
import { SiteShell } from "@/components/layout/SiteShell";
import { Alert, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/design-system";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import { listPinnedTopics } from "@/modules/discussion";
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

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: Promise<{ section?: string | string[] }>;
}) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const activeSection = parseAdminSection(resolvedSearchParams?.section);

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
    pinnedTopics,
    siteConfig,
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
    listPinnedTopics(db, { includeAllForAdmin: true }),
    safeGetPublicSiteConfig(),
  ]);
  const { branding, settings: siteSettings } = siteConfig;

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

  const currentSectionMeta =
    ADMIN_SECTIONS.find((section) => section.key === activeSection) ?? ADMIN_SECTIONS[0]!;

  return (
    <AdminShell
      viewer={access.auth.user}
      activePath="/admin"
      activeSection={activeSection}
      branding={branding}
      siteSettings={siteSettings}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-5 py-4">
        <div>
          <h1 className="text-base font-semibold text-[var(--hp-text-primary)]">
            {currentSectionMeta.label} — {siteSettings.siteName} 管理后台
          </h1>
          <p className="mt-1 text-xs text-[var(--hp-text-muted)]">
            {currentSectionMeta.description}；所有高敏操作强制执行身份验证并留痕。
          </p>
        </div>
        <Link href="/admin/updates" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
          前往在线升级中心 →
        </Link>
      </div>

      {activeSection === "overview" ? (
        <div id="admin-overview" className="space-y-4">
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
              当前中央邮箱域名白名单为空，普通用户注册、登录及发信处于受控关闭状态。请先在下方完成高敏身份密码重验证，再前往「
              <Link href="/admin?section=settings#admin-email-allowlist" className="underline">
                系统设置 · 中央邮箱域名白名单
              </Link>
              」添加首个允许域名。
            </Alert>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>管理功能分组导航</CardTitle>
              <CardDescription>
                按业务域分栏操作，点击对应分组卡片即可直达管理工作台。
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {ADMIN_SECTIONS.filter((item) => item.key !== "overview").map((item) => {
                  const IconMap: Record<AdminSectionMeta["key"], typeof LayoutDashboard> = {
                    overview: LayoutDashboard,
                    users: Users,
                    community: Layers,
                    merchants: Store,
                    trade: ShieldCheck,
                    compliance: Scale,
                    settings: Settings,
                    audit: ScrollText,
                    updates: ArrowUpCircle,
                  };
                  const Icon = IconMap[item.key];
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      className="flex items-start gap-3 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/55 p-3 text-xs transition-colors hover:border-[var(--hp-accent)] hover:bg-[var(--hp-surface-hover)]/65 no-underline"
                    >
                      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--hp-radius-md)] bg-[var(--hp-accent-soft)] text-[var(--hp-accent-fg)]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-[var(--hp-text-primary)]">{item.label}</div>
                        <p className="text-[11px] leading-relaxed text-[var(--hp-text-muted)]">
                          {item.description}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <AdminConsoleClient
        activeSection={activeSection}
        initialBranding={branding}
        initialSiteSettings={siteSettings}
        initialPinnedTopics={pinnedTopics}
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
    </AdminShell>
  );
}
