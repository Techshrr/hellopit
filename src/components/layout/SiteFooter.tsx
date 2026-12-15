import Link from "next/link";

export interface SiteFooterProps {
  tradeHref?: string;
}

export function SiteFooter({ tradeHref = "/trade-intents" }: SiteFooterProps) {
  return (
    <footer className="mt-8 border-t border-[var(--hp-border)] bg-[var(--hp-surface)] text-xs text-[var(--hp-text-muted)]">
      <div className="mx-auto max-w-6xl px-3 py-8 sm:px-4">
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          <div className="col-span-2 sm:col-span-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-slate-900 text-xs font-bold text-white dark:bg-slate-100 dark:text-slate-900">
                H
              </span>
              <span className="text-sm font-bold tracking-tight text-[var(--hp-text)]">
                HelloPit
              </span>
            </div>
            <p className="mt-2.5 leading-relaxed text-[var(--hp-text-secondary)]">
              融合秩序感与现代互动体验的技术讨论社区与轻量交易信息撮合平台。
            </p>
            <p className="mt-2 text-[11px] text-[var(--hp-text-muted)]">
              快捷键：/ 搜索 · j / k 移动 · r 快速回复
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text)]">社区与市场</h3>
            <ul className="mt-2.5 space-y-1.5">
              <li>
                <Link href="/" className="hover:text-[var(--hp-text)] hover:underline">
                  技术讨论首页
                </Link>
              </li>
              <li>
                <Link href={tradeHref} className="hover:text-[var(--hp-text)] hover:underline">
                  轻量交易市场
                </Link>
              </li>
              <li>
                <Link href="/merchants/new" className="hover:text-[var(--hp-text)] hover:underline">
                  商家入驻申请
                </Link>
              </li>
              <li>
                <Link href="/about" className="hover:text-[var(--hp-text)] hover:underline">
                  关于 HelloPit
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text)]">帮助与支持</h3>
            <ul className="mt-2.5 space-y-1.5">
              <li>
                <Link href="/help" className="hover:text-[var(--hp-text)] hover:underline">
                  帮助中心
                </Link>
              </li>
              <li>
                <Link href="/help#contact" className="hover:text-[var(--hp-text)] hover:underline">
                  联系与反馈
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/content-reporting-policy"
                  className="hover:text-[var(--hp-text)] hover:underline"
                >
                  内容与交易举报说明
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/privacy-requests"
                  className="hover:text-[var(--hp-text)] hover:underline"
                >
                  隐私权利请求入口
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text)]">法律与合规政策</h3>
            <ul className="mt-2.5 space-y-1.5">
              <li>
                <Link
                  href="/legal/terms-of-service"
                  className="hover:text-[var(--hp-text)] hover:underline"
                >
                  服务条款
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/privacy-policy"
                  className="hover:text-[var(--hp-text)] hover:underline"
                >
                  隐私政策
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/acceptable-use-policy"
                  className="hover:text-[var(--hp-text)] hover:underline"
                >
                  可接受使用政策
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/trade-disclaimer"
                  className="hover:text-[var(--hp-text)] hover:underline"
                >
                  交易免责声明
                </Link>
              </li>
              <li>
                <Link href="/legal" className="hover:text-[var(--hp-text)] hover:underline">
                  全部 8 项法律政策 →
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2 border-t border-[var(--hp-border)] pt-4 text-[11px] text-[var(--hp-text-muted)] sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 HelloPit · 运营主体声明见服务条款 · 平台仅提供信息撮合与交易过程记录，不提供资金托管、支付或担保。</p>
          <p>简体中文版</p>
        </div>
      </div>
    </footer>
  );
}
