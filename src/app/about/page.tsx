import type { Metadata } from "next";
import Link from "next/link";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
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
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer}>
      <article className="divide-y divide-[var(--hp-border)] rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)]">
        <header className="px-5 py-4">
          <h1 className="text-lg font-semibold text-[var(--hp-text)]">关于 HelloPit</h1>
          <p className="mt-1 text-xs leading-relaxed text-[var(--hp-text-muted)]">
            融合清晰社区秩序与现代流畅交互的技术讨论社区与轻量交易信息撮合平台。
          </p>
        </header>

        <section id="community" className="space-y-3 px-5 py-4 text-sm leading-relaxed text-[var(--hp-text-secondary)]">
          <h2 className="text-sm font-semibold text-[var(--hp-text)]">社区定位与核心原则</h2>
          <p>
            HelloPit 致力于打造克制、高信噪比的技术交流空间：帖子按线性时间顺序推进、支持不可变补充说明与精确楼层引用，避免信息在嵌套讨论中碎片化丢失。
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-xs">
            <li>严格执行邮箱验证与白名单准入，保障社区账户真实性与低垃圾信息密度；</li>
            <li>通过 TL0–TL7 八级信任等级评估与追加式积分账本，区分新成员与长期贡献者权限；</li>
            <li>所有治理操作均记录不可篡改审计日志，节点版主权限与超级管理员职责明确分离。</li>
          </ul>
        </section>

        <section className="space-y-3 px-5 py-4 text-sm leading-relaxed text-[var(--hp-text-secondary)]">
          <h2 className="text-sm font-semibold text-[var(--hp-text)]">轻量交易信息与平台边界</h2>
          <p>
            HelloPit 仅提供信息展示、交易意向建单、五态进度追踪与双盲交易评价工具，不介入线下沟通、物流交付或合同款项结算：
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-xs">
            <li>支持已达 TL3 的个人会员及通过主体核验的个人/企业认证商家发布交易主题；</li>
            <li>平台严格不提供站内支付、资金托管、余额充值、赔付或线上交易仲裁；</li>
            <li>交易正式成立后，双方可按单笔交易授权交换外部联系方式，并在终态自动隐藏。</li>
          </ul>
        </section>

        <footer className="flex flex-wrap items-center gap-3 px-5 py-3 text-xs">
          <Link href="/help" className="font-medium text-[var(--hp-accent)] hover:underline">
            查看帮助中心
          </Link>
          <Link href="/merchants/new" className="font-medium text-[var(--hp-accent)] hover:underline">
            了解商家入驻
          </Link>
          <Link href="/legal" className="font-medium text-[var(--hp-accent)] hover:underline">
            阅读完整法律政策
          </Link>
        </footer>
      </article>
    </SiteShell>
  );
}
