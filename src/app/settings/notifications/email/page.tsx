import type { Metadata } from "next";
import { zhCN } from "@/shared/copy/zh-CN";
import { SettingsNotificationsView } from "../../_lib/notifications-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `邮件通知偏好 · 账号设置 — ${zhCN.site.name}`,
};

export default async function EmailPreferencesPage() {
  return <SettingsNotificationsView />;
}
