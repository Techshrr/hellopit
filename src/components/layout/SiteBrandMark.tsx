"use client";

import { useState } from "react";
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
 * - 未配置自定义品牌资源或图片加载失败时，展示默认几何徽标与动态站点名称；
 * - 管理员上传亮/暗主题 LOGO 后，旁显站点名称保证品牌辨识度并按主题自动切换。
 */
export function SiteBrandMark({
  branding,
  siteName = "HelloPit",
  size = 26,
  labelClassName,
  showLabelWithCustomLogo = true,
}: SiteBrandMarkProps) {
  const [lightImgFailed, setLightImgFailed] = useState(false);
  const [darkImgFailed, setDarkImgFailed] = useState(false);

  const lightLogo = branding?.assets.logo_light ?? null;
  const darkLogo = branding?.assets.logo_dark ?? null;
  const hasLightLogo = Boolean(lightLogo && !lightImgFailed);
  const hasDarkLogo = Boolean(darkLogo && !darkImgFailed);
  const heightStyle = { height: size };

  if (!hasLightLogo && !hasDarkLogo) {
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
      {hasLightLogo && lightLogo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={lightLogo.url}
          alt={siteName}
          style={heightStyle}
          data-testid="site-brand-logo-light"
          onError={() => setLightImgFailed(true)}
          className={cn(
            "w-auto max-w-[160px] rounded-[var(--hp-radius-sm)] object-contain",
            hasDarkLogo ? "block dark:hidden" : "block"
          )}
        />
      ) : (
        <span className="inline-flex items-center gap-2 dark:hidden">
          <HelloPitLogoMark size={size} />
        </span>
      )}

      {hasDarkLogo && darkLogo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={darkLogo.url}
          alt={siteName}
          style={heightStyle}
          data-testid="site-brand-logo-dark"
          onError={() => setDarkImgFailed(true)}
          className="hidden w-auto max-w-[160px] rounded-[var(--hp-radius-sm)] object-contain dark:block"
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
