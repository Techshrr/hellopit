import type { Metadata } from "next";
import { SettingsDeleteAccountPanel } from "@/components/settings/SettingsDeleteAccountPanel";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { getAccountCredentialsSummary, getIdentityDeps } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";
import { requireSettingsViewer } from "../_lib/require-settings-viewer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `注销账号 · 账号设置 — ${zhCN.site.name}`,
};

export default async function SettingsDeleteAccountPage() {
  const viewer = await requireSettingsViewer();
  const deps = getIdentityDeps();
  const summary = await getAccountCredentialsSummary(deps, {
    accountId: viewer.accountId,
    sessionPublicId: viewer.sessionPublicId,
  });

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="delete-account"
      title="注销账号"
      description="如果您决定不再使用当前账号，可以在确认影响范围与二次身份验证后永久注销。"
    >
      <SettingsDeleteAccountPanel
        currentUsername={viewer.user.username}
        initialSummary={summary}
      />
    </SettingsPageShell>
  );
}
