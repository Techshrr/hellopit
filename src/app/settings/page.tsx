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
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {zhCN.auth.settingsTitle}
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {zhCN.auth.settingsDesc}
          </p>
        </header>

        <dl className="grid grid-cols-1 gap-2 rounded border border-neutral-100 bg-neutral-50 p-3 text-xs sm:grid-cols-3 dark:border-neutral-800 dark:bg-neutral-800/40">
          <div>
            <dt className="text-neutral-500 dark:text-neutral-400">用户名</dt>
            <dd className="mt-0.5 font-medium text-neutral-900 dark:text-neutral-100">
              {access.auth.user.username}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 dark:text-neutral-400">公开 ID</dt>
            <dd className="mt-0.5 font-mono text-neutral-900 dark:text-neutral-100">
              {access.auth.user.publicId}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 dark:text-neutral-400">信任等级 / 状态</dt>
            <dd className="mt-0.5 font-medium text-neutral-900 dark:text-neutral-100">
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

        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-200 p-4 text-xs dark:border-neutral-800">
          <div>
            <div className="font-semibold text-neutral-900 dark:text-neutral-100">
              邮件通知偏好与退订管理
            </div>
            <p className="mt-0.5 text-neutral-500 dark:text-neutral-400">
              分类控制社区互动、交易进展及产品动态邮件提醒。
            </p>
          </div>
          <Link
            href="/settings/notifications/email"
            className="rounded border border-neutral-300 px-3 py-1.5 font-medium text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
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
          className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Credit 积分与流水
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                追加式不可变账本记录 · {creditSummary.checkedInToday ? "今日已签到" : "今日尚未签到"}
              </p>
            </div>
            <div className="rounded bg-neutral-100 px-2.5 py-1 text-xs font-semibold text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100">
              {`总 Credit：${creditSummary.totalCredit}`}
            </div>
          </div>

          {creditSummary.entries.length === 0 ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              暂无积分流水记录。
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                    <th className="py-1.5 pr-3 font-medium">原因</th>
                    <th className="py-1.5 pr-3 font-medium">来源</th>
                    <th className="py-1.5 pr-3 font-medium">变动</th>
                    <th className="py-1.5 font-medium">时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {creditSummary.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-1.5 pr-3 text-neutral-800 dark:text-neutral-200">
                        {entry.reason}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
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
                      <td className="py-1.5 text-neutral-500 dark:text-neutral-400">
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

        <div className="rounded border border-neutral-200 p-4 text-xs dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
                个人隐私权利与数据导出（V2-T06）
              </h2>
              <p className="mt-0.5 text-neutral-500 dark:text-neutral-400">
                可发起个人数据脱敏导出、访问、更正或合规删除请求。
              </p>
            </div>
            <Link
              href="/legal/privacy-requests"
              className="rounded border border-neutral-300 px-3 py-1 font-medium text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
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
