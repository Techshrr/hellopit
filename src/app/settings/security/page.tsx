import type { Metadata } from "next";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { SettingsSecurityPanel } from "@/components/settings/SettingsSecurityPanel";
import { getAccountCredentialsSummary, getIdentityDeps } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";
import { requireSettingsViewer } from "../_lib/require-settings-viewer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `账号与安全 · 账号设置 — ${zhCN.site.name}`,
};

export default async function SettingsSecurityPage() {
  const viewer = await requireSettingsViewer();
  const deps = getIdentityDeps();
  const summary = await getAccountCredentialsSummary(deps, {
    accountId: viewer.accountId,
    sessionPublicId: viewer.sessionPublicId,
  });

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="security"
      title="账号与安全"
      description="设置或更换登录密码、管理安全绑定邮箱，保障账户访问安全。"
    >
      <SettingsSecurityPanel initialSummary={summary} />
    </SettingsPageShell>
  );
}
