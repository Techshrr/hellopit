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
      <section className="space-y-4 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-5">
        <header className="border-b border-[var(--hp-border-soft)] pb-3">
          <h1 className="text-base font-semibold text-[var(--hp-text)]">
            {zhCN.auth.settingsTitle}
          </h1>
          <p className="mt-1 text-xs text-[var(--hp-text-muted)]">
            {zhCN.auth.settingsDesc}
          </p>
        </header>

        <dl className="grid grid-cols-1 gap-3 rounded-md border border-[var(--hp-border-soft)] bg-[var(--hp-surface-subtle)] p-3.5 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-[var(--hp-text-muted)]">用户名</dt>
            <dd className="mt-0.5 font-medium text-[var(--hp-text)]">
              {access.auth.user.username}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--hp-text-muted)]">公开 ID</dt>
            <dd className="mt-0.5 font-mono text-[var(--hp-text)]">
              {access.auth.user.publicId}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--hp-text-muted)]">信任等级 / 状态</dt>
            <dd className="mt-0.5 font-medium text-[var(--hp-text)]">
              {`TL${access.auth.user.trustLevel} · 已验证邮箱 · ${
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

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4 text-xs">
          <div>
            <div className="font-semibold text-[var(--hp-text)]">
              邮件通知偏好与退订管理
            </div>
            <p className="mt-0.5 text-[var(--hp-text-muted)]">
              分类控制社区互动、交易进展及产品动态邮件提醒。
            </p>
          </div>
          <Link
            href="/settings/notifications/email"
            className="hp-btn hp-btn-secondary hp-btn-sm"
          >
            管理邮件偏好
          </Link>
        </div>

        <SettingsCredentialsPanel initialSummary={credentialsSummary} />

        <SettingsLifecyclePanel
          currentUsername={access.auth.user.username}
          cooldownDays={getValidatedV1Defaults().usernameChangeCooldownDays}
        />

        <section
          id="credit-ledger"
          className="space-y-3 rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--hp-text)]">
                社区积分（Credit）与流水明细
              </h2>
              <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
                追加式不可变账本记录 · {creditSummary.checkedInToday ? "今日已签到" : "今日尚未签到"}
              </p>
            </div>
            <div className="rounded bg-[var(--hp-surface-muted)] px-2.5 py-1 text-xs font-semibold text-[var(--hp-text)]">
              {`总 Credit：${creditSummary.totalCredit}`}
            </div>
          </div>

          {creditSummary.entries.length === 0 ? (
            <p className="text-xs text-[var(--hp-text-muted)]">
              暂无积分流水记录。
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--hp-border)] text-[var(--hp-text-muted)]">
                    <th className="py-1.5 pr-3 font-medium">原因</th>
                    <th className="py-1.5 pr-3 font-medium">来源</th>
                    <th className="py-1.5 pr-3 font-medium">变动</th>
                    <th className="py-1.5 font-medium">时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hp-border-soft)]">
                  {creditSummary.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-1.5 pr-3 text-[var(--hp-text)]">
                        {entry.reason}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-[11px] text-[var(--hp-text-muted)]">
                        {`${entry.sourceType}:${entry.sourceId}`}
                      </td>
                      <td
                        className={`py-1.5 pr-3 font-mono font-medium ${
                          entry.delta >= 0
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-amber-700 dark:text-amber-400"
                        }`}
                      >
                        {entry.delta > 0 ? `+${entry.delta}` : `${entry.delta}`}
                      </td>
                      <td className="py-1.5 text-[var(--hp-text-muted)]">
                        {entry.createdAt.slice(0, 16).replace("T", " ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <SettingsPreferencesPanel
          initialBookmarks={bookmarkedTopics}
          initialIgnores={ignoredTopics}
        />

        <div className="rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-[var(--hp-text)]">
                个人隐私权利与数据导出
              </h2>
              <p className="mt-0.5 text-[var(--hp-text-muted)]">
                可发起个人数据脱敏导出、访问、更正或合规删除请求。
              </p>
            </div>
            <Link
              href="/legal/privacy-requests"
              className="hp-btn hp-btn-secondary hp-btn-sm"
            >
              前往隐私中心
            </Link>
          </div>
        </div>

        <SettingsSessionsPanel initialSessions={sessions} />
      </section>
    </SiteShell>
  );
}
