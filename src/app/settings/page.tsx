import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SettingsCredentialsPanel } from "@/components/auth/SettingsCredentialsPanel";
import { SettingsLifecyclePanel } from "@/components/auth/SettingsLifecyclePanel";
import { SettingsLocalePreferencesPanel } from "@/components/auth/SettingsLocalePreferencesPanel";
import { SettingsSessionsPanel } from "@/components/auth/SettingsSessionsPanel";
import { SettingsPreferencesPanel } from "@/components/engagement/SettingsPreferencesPanel";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui";
import { cn } from "@/design-system";
import { formatCreditReason, formatCreditSource, formatDateTimeCn } from "@/shared/copy/labels";
import {
  getAccountCreditSummary,
  listBookmarkedTopics,
  listIgnoredTopics,
} from "@/modules/engagement";
import {
  getAccountCredentialsSummary,
  getAccountPreferences,
  getAccountTrustLevelOverview,
  getIdentityDeps,
  listActiveSessions,
} from "@/modules/identity";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { getValidatedV1Defaults } from "@/shared/config/v1-defaults";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.settingsTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.settingsDesc,
};

export default async function SettingsPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const db = getDb();
  const deps = getIdentityDeps();
  const [
    tabs,
    nodes,
    sessions,
    credentialsSummary,
    creditSummary,
    bookmarkedTopics,
    ignoredTopics,
    tlOverview,
    accountPreferences,
  ] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listActiveSessions(deps, access.auth.accountId, access.auth.tokenHash),
    getAccountCredentialsSummary(deps, {
      accountId: access.auth.accountId,
      sessionPublicId: access.auth.sessionPublicId,
    }),
    getAccountCreditSummary(db, access.auth.accountId, 20),
    listBookmarkedTopics(db, access.auth.accountId, 50),
    listIgnoredTopics(db, access.auth.accountId, 50),
    getAccountTrustLevelOverview(db, access.auth.accountId),
    getAccountPreferences(db, access.auth.accountId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-base">{zhCN.auth.settingsTitle}</CardTitle>
          <CardDescription>{zhCN.auth.settingsDesc}</CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <nav
            aria-label="个人中心分区导航"
            className="flex flex-wrap items-center gap-2 border-b border-[var(--hp-divider)] pb-3 text-xs"
          >
            <a href="#account-overview" className="rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] px-3 py-1.5 font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline">
              基本资料
            </a>
            <a href="#security-credentials" className="rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] px-3 py-1.5 font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline">
              安全与凭据
            </a>
            <a href="#credit-ledger" className="rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] px-3 py-1.5 font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline">
              积分明细
            </a>
            <a href="#privacy-sessions" className="rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] px-3 py-1.5 font-medium text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] no-underline">
              隐私与登录设备
            </a>
          </nav>

          <dl id="account-overview" className="grid grid-cols-1 gap-3 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-4 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-[var(--hp-text-muted)]">用户名</dt>
              <dd className="mt-0.5 font-medium text-[var(--hp-text-primary)]">
                {access.auth.user.username}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--hp-text-muted)]">会员编号</dt>
              <dd className="mt-0.5 font-mono text-[var(--hp-text-primary)]">
                {access.auth.user.publicId}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--hp-text-muted)]">信任等级 / 状态</dt>
              <dd className="mt-0.5 font-medium text-[var(--hp-text-primary)]">
                {`信任等级 ${access.auth.user.trustLevel} 级 · 已验证邮箱 · ${
                  tlOverview?.manualOverride ? "管理员手动设定" : "自动评估"
                }`}
              </dd>
            </div>
          </dl>

          <SettingsLocalePreferencesPanel
            initialLocale={accountPreferences.locale}
            initialTimeZone={accountPreferences.timeZone}
            initialCountryCode={accountPreferences.residenceCountryCode}
          />

          <Card className="flex flex-wrap items-center justify-between gap-2 p-4 text-xs">
            <div>
              <div className="font-semibold text-[var(--hp-text-primary)]">
                邮件通知偏好与退订管理
              </div>
              <p className="mt-0.5 text-[var(--hp-text-muted)]">
                分类控制社区互动、交易进展及产品动态邮件提醒。
              </p>
            </div>
            <Link
              href="/settings/notifications/email"
              className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
            >
              管理邮件偏好
            </Link>
          </Card>

          <div id="security-credentials" className="space-y-5">
            <SettingsCredentialsPanel initialSummary={credentialsSummary} />

            <SettingsLifecyclePanel
              currentUsername={access.auth.user.username}
              cooldownDays={getValidatedV1Defaults().usernameChangeCooldownDays}
            />
          </div>

          <Card id="credit-ledger" className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
                  社区积分与流水明细
                </h2>
                <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
                  积分变动实时记录，公开透明 · {creditSummary.checkedInToday ? "今日已签到" : "今日尚未签到"}
                </p>
              </div>
              <Badge variant="neutral" size="md" className="font-semibold tabular-nums">
                {`总积分：${creditSummary.totalCredit}`}
              </Badge>
            </div>

            {creditSummary.entries.length === 0 ? (
              <p className="text-xs text-[var(--hp-text-muted)]">暂无积分流水记录。</p>
            ) : (
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>原因</TableHead>
                    <TableHead>来源</TableHead>
                    <TableHead>变动</TableHead>
                    <TableHead>时间</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {creditSummary.entries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell>{formatCreditReason(entry.reason)}</TableCell>
                      <TableCell className="text-[11px] text-[var(--hp-text-muted)]">
                        {formatCreditSource(entry.sourceType, entry.sourceId)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "font-mono font-medium tabular-nums",
                          entry.delta >= 0
                            ? "text-[var(--hp-success-fg)]"
                            : "text-[var(--hp-warning-fg)]"
                        )}
                      >
                        {entry.delta > 0 ? `+${entry.delta}` : `${entry.delta}`}
                      </TableCell>
                      <TableCell className="text-[var(--hp-text-muted)] tabular-nums">
                        {formatDateTimeCn(entry.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>

          <SettingsPreferencesPanel
            initialBookmarks={bookmarkedTopics}
            initialIgnores={ignoredTopics}
          />

          <div id="privacy-sessions" className="space-y-5">
            <Card className="p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-[var(--hp-text-primary)]">
                    个人隐私权利与数据导出
                  </h2>
                  <p className="mt-0.5 text-[var(--hp-text-muted)]">
                    可发起个人数据脱敏导出、访问、更正或合规删除请求。
                  </p>
                </div>
                <Link
                  href="/legal/privacy-requests"
                  className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
                >
                  前往隐私中心
                </Link>
              </div>
            </Card>

            <SettingsSessionsPanel initialSessions={sessions} />
          </div>
        </CardContent>
      </Card>
    </SiteShell>
  );
}
