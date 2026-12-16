import Link from "next/link";
import type { Metadata } from "next";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { buttonVariants, Card } from "@/components/ui";
import { cn } from "@/design-system";
import { zhCN } from "@/shared/copy/zh-CN";
import { requireSettingsViewer } from "../_lib/require-settings-viewer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `隐私与数据 · 账号设置 — ${zhCN.site.name}`,
};

export default async function SettingsPrivacyPage() {
  const viewer = await requireSettingsViewer();

  return (
    <SettingsPageShell
      viewer={viewer.user}
      activeKey="privacy"
      title="隐私与数据"
      description="了解您在社区的公开展示边界，提交个人数据导出、访问、更正或删除申请。"
    >
      <div className="space-y-4">
        <Card className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
                个人数据导出与隐私权利申请
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--hp-text-muted)]">
                您可以申请获取本人账号的脱敏资料副本、申请更正不准确信息，或就特定数据提交合规处理申请。
              </p>
            </div>
            <Link
              href="/legal/privacy-requests"
              className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
            >
              提交隐私申请
            </Link>
          </div>
        </Card>

        <Card className="p-5 space-y-2.5 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
          <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
            公开主页与隐私边界说明
          </h2>
          <p>
            您的公开个人主页（<Link href={`/u/${encodeURIComponent(viewer.user.username)}`} className="text-[var(--hp-accent-fg)] hover:underline">@{viewer.user.username}</Link>）仅展示用户名、个人简介、加入时间、社区等级及您公开发表的帖子与回复。
          </p>
          <p>
            您的登录邮箱、密码凭据、绑定设备记录及内部审计信息始终受到严格隔离保护，绝不会对外展示给其他社区成员。
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/legal/privacy-policy"
              className="text-[var(--hp-accent-fg)] hover:underline"
            >
              阅读《隐私政策》
            </Link>
            <Link
              href="/legal/cookie-policy"
              className="text-[var(--hp-accent-fg)] hover:underline"
            >
              阅读《Cookie 政策》
            </Link>
          </div>
        </Card>
      </div>
    </SettingsPageShell>
  );
}
