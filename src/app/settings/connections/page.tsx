import type { Metadata } from "next";
import { SettingsConnectionsPanel } from "@/components/settings/SettingsConnectionsPanel";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { getAccountCredentialsSummary, getIdentityDeps } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";
import { requireSettingsViewer } from "../_lib/require-settings-viewer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `登录方式 · 账号设置 — ${zhCN.site.name}`,
};

export default async function SettingsConnectionsPage() {
  const viewer = await requireSettingsViewer();
  const deps = getIdentityDeps();
  const summary = await getAccountCredentialsSummary(deps, {
    accountId: viewer.accountId,
    sessionPublicId: viewer.sessionPublicId,
  });

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="connections"
      title="登录方式"
      description="绑定或解绑 GitHub、Google 等第三方授权账号，便捷安全地登录社区。"
    >
      <SettingsConnectionsPanel initialSummary={summary} />
    </SettingsPageShell>
  );
}
