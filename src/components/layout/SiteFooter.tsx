import Link from "next/link";
import {
  DEFAULT_SITE_BASIC_SETTINGS,
  type PublicSiteBranding,
  type SiteBasicSettings,
} from "@/shared/branding/specs";
import { SiteBrandMark } from "./SiteBrandMark";

export interface SiteFooterProps {
  tradeHref?: string;
  branding?: PublicSiteBranding | null;
  settings?: SiteBasicSettings | null;
}

export function SiteFooter({
  tradeHref = "/trade-intents",
  branding,
  settings,
}: SiteFooterProps) {
  const effectiveSettings = settings ?? DEFAULT_SITE_BASIC_SETTINGS;
  const contactHref = effectiveSettings.contactUrl || "/help#contact";
  const isExternalContact = /^https?:\/\//i.test(contactHref);

  return (
    <footer className="mt-8 border-t border-[var(--hp-border)] bg-[var(--hp-surface)] text-xs text-[var(--hp-text-muted)]">
      <div className="mx-auto max-w-6xl px-3 py-8 sm:px-4">
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          <div className="col-span-2 sm:col-span-1">
            <SiteBrandMark
              branding={branding}
              siteName={effectiveSettings.siteName}
              size={24}
              labelClassName="text-sm"
            />
            <p className="mt-2.5 leading-relaxed text-[var(--hp-text-secondary)]">
              {effectiveSettings.description}
            </p>
            <p className="mt-2 hidden text-xs text-[var(--hp-text-muted)] md:block">
              快捷键：<kbd className="rounded border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-1.5 py-0.5 font-mono text-[11px]">/</kbd> 搜索 ·{" "}
              <kbd className="rounded border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-1.5 py-0.5 font-mono text-[11px]">j</kbd> /{" "}
              <kbd className="rounded border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-1.5 py-0.5 font-mono text-[11px]">k</kbd> 移动 ·{" "}
              <kbd className="rounded border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-1.5 py-0.5 font-mono text-[11px]">r</kbd> 快速回复
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text-primary)]">社区与市场</h3>
            <ul className="mt-2.5 space-y-1.5">
              <li>
                <Link href="/" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  技术讨论首页
                </Link>
              </li>
              <li>
                <Link href={tradeHref} className="hover:text-[var(--hp-text-primary)] hover:underline">
                  轻量交易市场
                </Link>
              </li>
              <li>
                <Link href="/merchants/new" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  商家入驻申请
                </Link>
              </li>
              <li>
                <Link href="/about" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  关于 HelloPit
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text-primary)]">帮助与支持</h3>
            <ul className="mt-2.5 space-y-1.5">
              <li>
                <Link href="/help" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  帮助中心
                </Link>
              </li>
              <li>
                {isExternalContact ? (
                  <a
                    href={contactHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[var(--hp-text-primary)] hover:underline"
                  >
                    联系与反馈
                  </a>
                ) : (
                  <Link href={contactHref} className="hover:text-[var(--hp-text-primary)] hover:underline">
                    联系与反馈
                  </Link>
                )}
              </li>
              {effectiveSettings.contactEmail ? (
                <li>
                  <a
                    href={`mailto:${effectiveSettings.contactEmail}`}
                    className="font-mono hover:text-[var(--hp-text-primary)] hover:underline"
                  >
                    {effectiveSettings.contactEmail}
                  </a>
                </li>
              ) : null}
              <li>
                <Link
                  href="/legal/content-reporting-policy"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  内容与交易举报说明
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/privacy-requests"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  隐私权利请求入口
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text-primary)]">法律与合规政策</h3>
            <ul className="mt-2.5 space-y-1.5">
              <li>
                <Link
                  href="/legal/terms-of-service"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  服务条款
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/privacy-policy"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  隐私政策
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/acceptable-use-policy"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  可接受使用政策
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/trade-disclaimer"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  交易免责声明
                </Link>
              </li>
              <li>
                <Link href="/legal" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  全部 8 项法律政策 →
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2 border-t border-[var(--hp-divider)] pt-4 text-xs text-[var(--hp-text-muted)] sm:flex-row sm:items-center sm:justify-between">
          <p>{effectiveSettings.copyright} · 运营主体声明见服务条款 · 平台仅提供信息撮合与交易过程记录，不提供资金托管、支付或担保。</p>
          <p>简体中文版</p>
        </div>
      </div>
    </footer>
  );
}
