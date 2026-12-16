import type { Metadata } from "next";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { SettingsSessionsPanel } from "@/components/settings/SettingsSessionsPanel";
import { getIdentityDeps, listActiveSessions } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";
import { requireSettingsViewer } from "../_lib/require-settings-viewer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `登录设备 · 账号设置 — ${zhCN.site.name}`,
};

export default async function SettingsSessionsPage() {
  const viewer = await requireSettingsViewer();
  const deps = getIdentityDeps();
  const sessions = await listActiveSessions(deps, viewer.accountId, viewer.tokenHash);

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="sessions"
      title="登录设备"
      description="查看当前保持登录状态的浏览器与设备，可随时下线不再使用的设备。"
    >
      <SettingsSessionsPanel initialSessions={sessions} />
    </SettingsPageShell>
  );
}
