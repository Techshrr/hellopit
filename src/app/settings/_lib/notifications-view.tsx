import Link from "next/link";
import { EmailPreferencesClient } from "@/components/notification/EmailPreferencesClient";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/design-system";
import { getOrCreateEmailPreferences } from "@/modules/notification";
import { getDb } from "@/shared/db";
import { requireSettingsViewer } from "./require-settings-viewer";

/**
 * /settings/notifications 与 /settings/notifications/email 复用的「通知设置」视图。
 */
export async function SettingsNotificationsView() {
  const viewer = await requireSettingsViewer();
  const preferences = await getOrCreateEmailPreferences(getDb(), viewer.accountId);

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="notifications"
      title="通知设置"
      description="按场景自主开关邮件提醒；关闭邮件不会影响站内通知列表与实时推送。"
      action={
        <Link
          href="/center?tab=notifications"
          className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
        >
          查看站内通知
        </Link>
      }
    >
      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-sm">
            邮件通知偏好中心
          </CardTitle>
          <CardDescription>
            重要账户安全验证邮件与交易通知不受此开关影响，确保您不会遗漏关键安全与履约提醒。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EmailPreferencesClient initial={preferences} />
        </CardContent>
      </Card>
    </SettingsPageShell>
  );
}
