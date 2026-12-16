import type { Metadata } from "next";
import Link from "next/link";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { buttonVariants, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/design-system";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `关于 HelloPit — ${zhCN.site.name}`,
  description: "了解 HelloPit 技术社区定位、社区秩序设计及轻量交易信息撮合边界。",
};

export default async function AboutPage() {
  const db = getDb();
  const [tabs, nodes, viewer] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getVerifiedPublicViewer(),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer} hideSidebar>
      <div className="mx-auto max-w-4xl">
        <Card>
          <article className="divide-y divide-[var(--hp-divider)]">
            <CardHeader className="border-none px-6 py-5">
              <CardTitle as="h1" className="text-xl">关于 HelloPit</CardTitle>
              <CardDescription className="text-sm">
                融合清晰社区秩序与流畅现代交互的技术讨论社区与轻量交易信息撮合平台。
              </CardDescription>
            </CardHeader>

            <CardContent id="community" className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">社区定位与核心原则</h2>
              <p>
                HelloPit 致力于打造克制、高信噪比的技术交流空间：帖子按线性时间顺序推进，支持正文补充说明与精确楼层引用，避免高质量讨论在碎片化嵌套中流失。
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>严格执行邮箱验证与白名单准入，保障社区账户真实性与低垃圾信息密度；</li>
                <li>通过 0 级至 7 级信任等级评估与透明的积分明细，区分新成员与长期贡献者权限；</li>
                <li>所有社区治理动作均完整留痕，版块版主权限与平台管理员职责明确分离。</li>
              </ul>
            </CardContent>

            <CardContent className="space-y-3 px-6 py-5 text-sm leading-7 text-[var(--hp-text-secondary)]">
              <h2 className="text-base font-semibold text-[var(--hp-text-primary)]">轻量交易信息与平台边界</h2>
              <p>
                HelloPit 仅提供信息发布、交易意向建单、过程进度记录与双向评价工具，不介入线下沟通、物流交付或合同款项结算：
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>支持信任等级 3 级及以上的个人会员，以及通过主体审核的个人或企业认证商家发布交易帖；</li>
                <li>平台不提供站内支付、资金托管、余额充值、赔付或线上交易仲裁服务；</li>
                <li>双方达成交易意向后，可按单笔交易授权交换外部联系方式，并在交易结束后自动隐藏。</li>
              </ul>
            </CardContent>

            <CardFooter className="border-none flex-wrap justify-start gap-2.5 px-6 py-4 text-xs">
              <Link href="/help" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                查看帮助中心
              </Link>
              <Link href="/merchants/new" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                了解商家入驻
              </Link>
              <Link href="/legal" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                阅读完整法律政策
              </Link>
            </CardFooter>
          </article>
        </Card>
      </div>
    </SiteShell>
  );
}
