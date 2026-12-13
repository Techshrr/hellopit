import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SettingsCredentialsPanel } from "@/components/auth/SettingsCredentialsPanel";
import { SettingsLifecyclePanel } from "@/components/auth/SettingsLifecyclePanel";
import { SettingsSessionsPanel } from "@/components/auth/SettingsSessionsPanel";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  getAccountCredentialsSummary,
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
  const [tabs, nodes, sessions, credentialsSummary] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    listActiveSessions(deps, access.auth.accountId, access.auth.tokenHash),
    getAccountCredentialsSummary(deps, {
      accountId: access.auth.accountId,
      sessionPublicId: access.auth.sessionPublicId,
    }),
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
              TL{access.auth.user.trustLevel} · 已验证邮箱
            </dd>
          </div>
        </dl>

        <SettingsCredentialsPanel initialSummary={credentialsSummary} />

        <SettingsLifecyclePanel
          currentUsername={access.auth.user.username}
          cooldownDays={getValidatedV1Defaults().usernameChangeCooldownDays}
        />

        <SettingsSessionsPanel initialSessions={sessions} />
      </section>
    </SiteShell>
  );
}
