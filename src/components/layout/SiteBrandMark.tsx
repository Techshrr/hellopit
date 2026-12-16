import { HelloPitLogoMark } from "@/components/ui";
import { cn } from "@/design-system";
import type { PublicSiteBranding } from "@/shared/branding/specs";

export interface SiteBrandMarkProps {
  branding?: PublicSiteBranding | null;
  siteName?: string;
  size?: number;
  labelClassName?: string;
  showLabelWithCustomLogo?: boolean;
}

/**
 * 全站统一品牌标识渲染器：
 * - 未配置自定义品牌资源时，展示默认几何徽标与动态站点名称；
 * - 管理员上传亮/暗主题 LOGO 后，按当前主题无闪烁自动切换展示。
 */
export function SiteBrandMark({
  branding,
  siteName = "HelloPit",
  size = 26,
  labelClassName,
  showLabelWithCustomLogo = false,
}: SiteBrandMarkProps) {
  const lightLogo = branding?.assets.logo_light ?? null;
  const darkLogo = branding?.assets.logo_dark ?? null;
  const heightStyle = { height: size };

  if (!lightLogo && !darkLogo) {
    return (
      <span className="inline-flex items-center gap-2" data-testid="site-brand-default">
        <HelloPitLogoMark size={size} />
        <span className={cn("font-bold tracking-tight text-[var(--hp-text-primary)]", labelClassName)}>
          {siteName}
        </span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2" data-testid="site-brand-custom">
      {lightLogo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={lightLogo.url}
          alt={siteName}
          style={heightStyle}
          data-testid="site-brand-logo-light"
          className={cn(
            "w-auto max-w-[160px] object-contain",
            darkLogo ? "block dark:hidden" : "block"
          )}
        />
      ) : (
        <span className="inline-flex items-center gap-2 dark:hidden">
          <HelloPitLogoMark size={size} />
          <span className={cn("font-bold tracking-tight text-[var(--hp-text-primary)]", labelClassName)}>
            {siteName}
          </span>
        </span>
      )}

      {darkLogo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={darkLogo.url}
          alt={siteName}
          style={heightStyle}
          data-testid="site-brand-logo-dark"
          className="hidden w-auto max-w-[160px] object-contain dark:block"
        />
      ) : null}

      {showLabelWithCustomLogo ? (
        <span className={cn("font-bold tracking-tight text-[var(--hp-text-primary)]", labelClassName)}>
          {siteName}
        </span>
      ) : null}
    </span>
  );
}
