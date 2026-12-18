import type { Metadata } from "next";
import Link from "next/link";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { DocsShell } from "@/components/layout/DocsShell";
import { buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, InlineCode } from "@/components/ui";
import { cn } from "@/design-system";
import { DEFAULT_ANTI_FLOOD_POLICY, formatCooldownDurationCn } from "@/shared/config/anti-flood";
import { zhCN } from "@/shared/copy/zh-CN";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `帮助中心 — ${zhCN.site.name}`,
  description: "HelloPit 账号注册验证、Markdown 写作、键盘快捷键、信任等级、商家认证与轻量交易指南。",
};

export default async function HelpPage() {
  const viewer = await getVerifiedPublicViewer();

  return (
    <DocsShell viewer={viewer} section="help">
      <div className="mx-auto max-w-4xl space-y-5">
        <Card>
          <CardHeader className="border-b border-[var(--hp-divider)] px-6 py-5">
            <CardTitle as="h1" className="text-xl">帮助中心</CardTitle>
            <CardDescription className="text-sm">
              快速了解 HelloPit 的账号准入、社区互动规则、快捷键操作、商家认证与轻量交易记录流程。
            </CardDescription>
            <div className="flex flex-wrap gap-2 pt-2 text-xs">
              <a href="#getting-started" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                新手入门与等级
              </a>
              <a href="#writing" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                发帖与 Markdown
              </a>
              <a href="#shortcuts" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                键盘快捷键
              </a>
              <a href="#trading" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                商家与交易协作
              </a>
              <a href="#anti-flood" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                防灌水与 AI 标注
              </a>
              <a href="#contact" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                举报与隐私支持
              </a>
            </div>
          </CardHeader>

          <article className="divide-y divide-[var(--hp-divider)]">
            <CardContent id="getting-started" className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">1. 账号注册、邮箱验证与信任等级</h2>
              <p>
                为保持高信噪比的讨论环境，HelloPit 开放使用获准的常用邮箱服务商注册，注册过程中需完成邮箱验证码校验方可成为正式会员（初始为信任等级 0 级）。
              </p>
              <p>
                随着持续参与技术讨论、每日签到、获得他人点赞与保持良好社区记录，系统将定期自动评估并提升您的信任等级（0 至 7 级）。达到 <strong className="text-[var(--hp-text-primary)]">信任等级 3 级及以上</strong> 的个人会员，或已通过主体审核的认证商家，方可在交易版块发布出售、求购与服务信息；所有已验证会员均可响应交易意向。
              </p>
            </CardContent>

            <CardContent id="writing" className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">2. 发帖写作、代码高亮与楼层引用</h2>
              <p>
                帖子与回复支持常用 Markdown 语法，代码块支持语言标识（例如 <InlineCode>```ts</InlineCode>、<InlineCode>```bash</InlineCode>、<InlineCode>```sql</InlineCode>）与一键复制；为保障社区安全，原始脚本标签与不安全协议会被自动过滤。
              </p>
              <p>
                每条回复拥有固定不变的楼层号（如 <InlineCode>#1</InlineCode>、<InlineCode>#2</InlineCode>），在编辑框输入 <InlineCode>@</InlineCode> 可快速提及参与者，输入 <InlineCode>#</InlineCode> 可快捷引用历史楼层；帖子在限时编辑窗口外仍可通过「补充内容」追加最新进展。
              </p>
            </CardContent>

            <CardContent id="shortcuts" className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">3. 键盘快捷键</h2>
              <p>在浏览社区帖子列表或阅读长帖时，可使用以下快捷键提升浏览效率（在输入框聚焦时自动禁用，不会打断打字）：</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/50 px-3.5 py-2.5 text-xs">
                  <span>聚焦顶部站内搜索框</span>
                  <kbd className="rounded border border-[var(--hp-border-strong)] bg-[var(--hp-surface)] px-2 py-0.5 font-mono text-[var(--hp-text-primary)]">/</kbd>
                </div>
                <div className="flex items-center justify-between rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/50 px-3.5 py-2.5 text-xs">
                  <span>在帖子列表中向下 / 向上移动</span>
                  <span className="flex items-center gap-1">
                    <kbd className="rounded border border-[var(--hp-border-strong)] bg-[var(--hp-surface)] px-2 py-0.5 font-mono text-[var(--hp-text-primary)]">j</kbd>
                    <span>/</span>
                    <kbd className="rounded border border-[var(--hp-border-strong)] bg-[var(--hp-surface)] px-2 py-0.5 font-mono text-[var(--hp-text-primary)]">k</kbd>
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/50 px-3.5 py-2.5 text-xs">
                  <span>打开当前高亮帖子</span>
                  <kbd className="rounded border border-[var(--hp-border-strong)] bg-[var(--hp-surface)] px-2 py-0.5 font-mono text-[var(--hp-text-primary)]">Enter</kbd>
                </div>
                <div className="flex items-center justify-between rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/50 px-3.5 py-2.5 text-xs">
                  <span>帖子详情页快速跳至回复框</span>
                  <kbd className="rounded border border-[var(--hp-border-strong)] bg-[var(--hp-surface)] px-2 py-0.5 font-mono text-[var(--hp-text-primary)]">r</kbd>
                </div>
              </div>
            </CardContent>

            <CardContent id="trading" className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">4. 商家入驻与轻量交易流程</h2>
              <p>
                经营主体可申请 <strong className="text-[var(--hp-text-primary)]">个人商家</strong>（实名核验与本人绑定）或 <strong className="text-[var(--hp-text-primary)]">企业商家</strong>（支持所有者、交易管理员与资料编辑员协作，其中资料编辑员仅维护公开资料，无法查看交易与联系方式）。
              </p>
              <p>
                双方达成初步意向并确认建单后，交易进入「进行中」状态，可按需披露或随时撤回本笔交易的外部联系方式、记录履约进度。交易完成后，仅在双方先后确认完成时才正式结单，随后开启为期 14 天的双向互评。
              </p>
            </CardContent>

            <CardContent id="anti-flood" className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">5. 防灌水规则与 AI 生成内容标注</h2>
              <p>
                为保持讨论区的高信息密度，若整条回复仅包含无实质信息的短词（去除空白与标点后完全匹配），系统将即时拒绝提交并触发回复冷却：
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DEFAULT_ANTI_FLOOD_POLICY.triggerWords.map((word) => (
                  <InlineCode key={word}>{word}</InlineCode>
                ))}
              </div>
              <p>
                默认首次触发冷却 <strong className="text-[var(--hp-text-primary)]">{formatCooldownDurationCn(DEFAULT_ANTI_FLOOD_POLICY.baseCooldownSeconds)}</strong>，24 小时内重复触发将按 <strong className="text-[var(--hp-text-primary)]">{DEFAULT_ANTI_FLOOD_POLICY.escalationMultiplier} 倍</strong> 递增（最高 {formatCooldownDurationCn(DEFAULT_ANTI_FLOOD_POLICY.maxCooldownSeconds)}）。平台管理员可根据版块性质在后台调整词表或为特定版块豁免。
              </p>
              <p>
                <strong className="text-[var(--hp-text-primary)]">AI 生成内容说明：</strong>发布主要由生成式人工智能（AI）撰写的帖子或回复时，请在正文开头显式标注「本文由 AI 辅助生成 / AI 生成」。未标注且被识别的低质 AI 内容，将依据社区治理规则处置并记录至公开
                <Link href="/ruling" className="mx-1 text-[var(--hp-accent)] hover:underline">
                  处罚公示
                </Link>
                。
              </p>
            </CardContent>

            <CardContent id="contact" className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">6. 联系我们、内容举报与隐私权利</h2>
              <p>
                如发现违规内容、欺诈线索或需要行使个人数据查阅、更正、导出及删除权利，请通过以下站内通道提交可追溯请求：
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <Link href="/ruling" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                  查看处罚公示
                </Link>
                <Link href="/moderation/my-reports" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                  查看我的举报进度
                </Link>
                <Link href="/legal/privacy-requests" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                  提交隐私数据请求
                </Link>
                <Link href="/legal/content-reporting-policy" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                  阅读内容举报政策
                </Link>
              </div>
            </CardContent>
          </article>
        </Card>
      </div>
    </DocsShell>
  );
}
