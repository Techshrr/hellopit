import type { Metadata } from "next";
import { SettingsLocalePreferencesPanel } from "@/components/settings/SettingsLocalePreferencesPanel";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { getAccountPreferences } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { requireSettingsViewer } from "../_lib/require-settings-viewer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `地区与时间 · 账号设置 — ${zhCN.site.name}`,
};

export default async function SettingsRegionPage() {
  const viewer = await requireSettingsViewer();
  const prefs = await getAccountPreferences(getDb(), viewer.accountId);

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="region"
      title="地区与时间"
      description="配置您日常所在时区与常驻国家/地区，确保时间展示与服务范围准确贴合需求。"
    >
      <SettingsLocalePreferencesPanel
        initialLocale={prefs.locale}
        initialTimeZone={prefs.timeZone}
        initialCountryCode={prefs.residenceCountryCode}
      />
    </SettingsPageShell>
  );
}
