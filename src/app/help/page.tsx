import type { Metadata } from "next";
import Link from "next/link";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, InlineCode } from "@/components/ui";
import { cn } from "@/design-system";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `帮助中心 — ${zhCN.site.name}`,
  description: "HelloPit 账号注册验证、Markdown 语法高亮、信任等级、商家认证与联系渠道指南。",
};

export default async function HelpPage() {
  const db = getDb();
  const [tabs, nodes, viewer] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getVerifiedPublicViewer(),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer}>
      <Card>
        <article className="divide-y divide-[var(--hp-divider)]">
          <CardHeader className="border-none px-5 py-4">
            <CardTitle as="h1" className="text-lg">帮助中心</CardTitle>
            <CardDescription>常见操作指南、权限说明与合规联系通道。</CardDescription>
          </CardHeader>

          <CardContent className="space-y-2.5 px-5 py-4 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
            <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">1. 账号注册、邮箱验证与信任等级</h2>
            <p>
              新用户须使用平台允许域名内的邮箱完成注册，并在验证邮箱后激活正式会员身份（初始为信任等级 0 级）。持续参与优质讨论、每日签到与按规发帖将随时间自动评估升级至 1 级至 7 级。
            </p>
            <p>
              仅达到 <strong className="text-[var(--hp-text-primary)]">信任等级 3 级及以上</strong> 的个人会员或已完成认证的商家，方可在交易版块发布出售、求购与服务帖；所有已验证会员均可作为买方或卖方响应交易意向。
            </p>
          </CardContent>

          <CardContent className="space-y-2.5 px-5 py-4 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
            <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">2. 发帖、代码高亮与回复交互</h2>
            <p>
              社区正文与回复支持标准 GFM Markdown，代码块支持语言标识（如 <InlineCode>```ts</InlineCode>、<InlineCode>```bash</InlineCode>、<InlineCode>```sql</InlineCode>）与一键复制；为防范跨站脚本风险，原始 HTML 与危险协议将被严格过滤。
            </p>
            <p>
              每条回复拥有固定楼层号（如 <InlineCode>#1</InlineCode>、<InlineCode>#2</InlineCode>），支持点击「回复此楼」快捷引用并在长帖中精确定位。帖子无回复时可在限时窗口内编辑或撤回，超窗后可通过「补充内容」追加正文说明。
            </p>
          </CardContent>

          <CardContent className="space-y-2.5 px-5 py-4 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
            <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">3. 商家入驻与轻量交易五态流程</h2>
            <p>
              支持自然人申请<strong className="text-[var(--hp-text-primary)]">个人商家</strong>（单一实名主体 1:1 绑定）与团队申请<strong className="text-[var(--hp-text-primary)]">企业商家</strong>（所有者、交易管理员、资料编辑员三层最小权限，资料编辑员严格无法读取任何交易数据）。
            </p>
            <p>
              交易意向接受后生成正式交易记录（初始状态为「进行中」），任一方可发起完成声明（「待确认完成」），仅在另一主体明确确认后进入「双方已确认完成」并开启双盲互评。
            </p>
          </CardContent>

          <CardContent id="contact" className="space-y-3 px-5 py-4 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
            <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">4. 联系我们、违规举报与隐私权利</h2>
            <p>
              如遇违规内容、疑似欺诈交易或账号隐私问题，请优先使用站内可追溯治理通道处理，管理员将在对应审计流程内响应：
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link href="/moderation/my-reports" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                查看我的举报进度
              </Link>
              <Link href="/legal/privacy-requests" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                提交隐私导出 / 删除请求
              </Link>
              <Link href="/legal/content-reporting-policy" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                阅读内容举报政策
              </Link>
            </div>
          </CardContent>
        </article>
      </Card>
    </SiteShell>
  );
}
