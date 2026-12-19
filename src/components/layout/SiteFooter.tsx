import Link from "next/link";
import { cn } from "@/design-system";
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
  maxWidthClass?: string;
  variant?: "full" | "compact";
}

export function SiteFooter({
  tradeHref = "/trade-intents",
  branding,
  settings,
  maxWidthClass = "max-w-6xl",
  variant = "full",
}: SiteFooterProps) {
  const effectiveSettings = settings ?? DEFAULT_SITE_BASIC_SETTINGS;
  const contactHref = effectiveSettings.contactUrl || "/help#contact";
  const isExternalContact = /^https?:\/\//i.test(contactHref);

  if (variant === "compact") {
    return (
      <footer className="mt-8 border-t border-[var(--hp-border)] bg-[var(--hp-surface)] text-xs text-[var(--hp-text-muted)]">
        <div
          className={cn(
            "mx-auto flex flex-col gap-2 px-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6",
            maxWidthClass
          )}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{effectiveSettings.copyright}</span>
            <span className="hidden text-[var(--hp-border-strong)] sm:inline" aria-hidden="true">|</span>
            <span className="text-[var(--hp-text-muted)]">仅提供讨论与交易记录协作，无资金托管</span>
          </div>
          <nav aria-label="页脚快捷链接" className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href="/help" className="hover:text-[var(--hp-text-primary)] hover:underline">
              帮助中心
            </Link>
            <Link href="/ruling" className="hover:text-[var(--hp-text-primary)] hover:underline">
              处罚公示
            </Link>
            <Link href="/legal/terms-of-service" className="hover:text-[var(--hp-text-primary)] hover:underline">
              服务条款
            </Link>
            <Link href="/legal/privacy-policy" className="hover:text-[var(--hp-text-primary)] hover:underline">
              隐私政策
            </Link>
            <Link href="/legal" className="hover:text-[var(--hp-text-primary)] hover:underline">
              法律与规则
            </Link>
          </nav>
        </div>
      </footer>
    );
  }

  return (
    <footer className="mt-10 border-t border-[var(--hp-border)] bg-[var(--hp-surface)] text-xs text-[var(--hp-text-muted)]">
      <div className={cn("mx-auto px-3 py-8 sm:px-6", maxWidthClass)}>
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
            {effectiveSettings.contactEmail ? (
              <p className="mt-2">
                <a
                  href={`mailto:${effectiveSettings.contactEmail}`}
                  className="font-mono text-xs text-[var(--hp-text-secondary)] hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  {effectiveSettings.contactEmail}
                </a>
              </p>
            ) : null}
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text-primary)]">社区与协作</h3>
            <ul className="mt-2.5 space-y-1.5">
              <li>
                <Link href="/" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  社区首页
                </Link>
              </li>
              <li>
                <Link href={tradeHref} className="hover:text-[var(--hp-text-primary)] hover:underline">
                  交易专区
                </Link>
              </li>
              <li>
                <Link href="/merchants/new" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  商家入驻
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
                    联系我们
                  </a>
                ) : (
                  <Link href={contactHref} className="hover:text-[var(--hp-text-primary)] hover:underline">
                    联系我们
                  </Link>
                )}
              </li>
              <li>
                <Link
                  href="/ruling"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  处罚公示
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/content-reporting-policy"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  举报与治理规则
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/privacy-requests"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  隐私权利入口
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-[var(--hp-text-primary)]">规则与协议</h3>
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
                  href="/legal/trade-disclaimer"
                  className="hover:text-[var(--hp-text-primary)] hover:underline"
                >
                  交易免责声明
                </Link>
              </li>
              <li>
                <Link href="/legal" className="hover:text-[var(--hp-text-primary)] hover:underline">
                  法律与规则中心
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-1.5 border-t border-[var(--hp-divider)] pt-4 text-xs text-[var(--hp-text-muted)] sm:flex-row sm:items-center sm:justify-between">
          <p>{effectiveSettings.copyright}</p>
          <p>平台仅提供社区讨论与交易记录协作，不提供资金托管或担保</p>
        </div>
      </div>
    </footer>
  );
}
