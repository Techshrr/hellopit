import type { Metadata } from "next";
import { zhCN } from "@/shared/copy/zh-CN";
import { SettingsProfileView } from "./_lib/profile-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `个人资料 · 账号设置 — ${zhCN.site.name}`,
  description: zhCN.auth.settingsDesc,
};

export default async function SettingsIndexPage() {
  return <SettingsProfileView />;
}
