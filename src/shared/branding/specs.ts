export const BRAND_ASSET_SLOTS = [
  "logo_light",
  "logo_dark",
  "favicon",
  "email_logo",
  "og_image",
] as const;

export type BrandAssetSlot = (typeof BRAND_ASSET_SLOTS)[number];

export interface BrandAssetSlotSpec {
  slot: BrandAssetSlot;
  label: string;
  description: string;
  recommendedSize: string;
  acceptHint: string;
  maxBytes: number;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  previewSurface: "light" | "dark" | "checker";
}

export const BRAND_ASSET_SPECS: Record<BrandAssetSlot, BrandAssetSlotSpec> = {
  logo_light: {
    slot: "logo_light",
    label: "浅色主题标志",
    description: "用于浅色背景顶部导航栏与页脚展示，建议采用深色文字或透明底横版标识。",
    recommendedSize: "建议 240 × 64 px（比例约 3:1 至 4:1）",
    acceptHint: "支持 PNG、JPEG、WebP，大小不超过 1 MB",
    maxBytes: 1024 * 1024,
    minWidth: 24,
    maxWidth: 2048,
    minHeight: 24,
    maxHeight: 1024,
    previewSurface: "light",
  },
  logo_dark: {
    slot: "logo_dark",
    label: "深色主题标志",
    description: "用于深色模式顶部导航栏与页脚展示，建议采用浅色反白透明底横版标识。",
    recommendedSize: "建议 240 × 64 px（比例约 3:1 至 4:1）",
    acceptHint: "支持 PNG、JPEG、WebP，大小不超过 1 MB",
    maxBytes: 1024 * 1024,
    minWidth: 24,
    maxWidth: 2048,
    minHeight: 24,
    maxHeight: 1024,
    previewSurface: "dark",
  },
  favicon: {
    slot: "favicon",
    label: "浏览器网站图标",
    description: "显示于浏览器标签页、书签栏与快捷方式，建议使用高对比度方形图标。",
    recommendedSize: "建议 64 × 64 px 或 128 × 128 px（1:1 方形）",
    acceptHint: "支持 PNG、JPEG、WebP，大小不超过 512 KB",
    maxBytes: 512 * 1024,
    minWidth: 16,
    maxWidth: 512,
    minHeight: 16,
    maxHeight: 512,
    previewSurface: "checker",
  },
  email_logo: {
    slot: "email_logo",
    label: "系统邮件头部标志",
    description: "嵌入通知与验证邮件顶部横幅（深色页眉背景），未配置时显示默认品牌文字标识。",
    recommendedSize: "建议 240 × 60 px（浅色或透明底 PNG）",
    acceptHint: "支持 PNG、JPEG、WebP，大小不超过 512 KB",
    maxBytes: 512 * 1024,
    minWidth: 24,
    maxWidth: 1200,
    minHeight: 24,
    maxHeight: 600,
    previewSurface: "dark",
  },
  og_image: {
    slot: "og_image",
    label: "网站分享封面图",
    description: "用于社交平台、聊天工具与搜索引擎抓取链接卡片预览时的默认封面图。",
    recommendedSize: "建议 1200 × 630 px（标准社交分享横幅）",
    acceptHint: "支持 PNG、JPEG、WebP，大小不超过 2 MB",
    maxBytes: 2 * 1024 * 1024,
    minWidth: 200,
    maxWidth: 2400,
    minHeight: 120,
    maxHeight: 1800,
    previewSurface: "light",
  },
};

export const BRAND_ASSET_URL_PREFIX = "/api/v1/branding/assets";

export interface BrandAssetMeta {
  slot: BrandAssetSlot;
  version: string;
  contentType: "image/png" | "image/jpeg";
  width: number;
  height: number;
  sizeBytes: number;
  updatedAt: string;
  url: string;
}

export interface PublicSiteBranding {
  updatedAt: string | null;
  assets: Record<BrandAssetSlot, BrandAssetMeta | null>;
}

export function isBrandAssetSlot(value: string): value is BrandAssetSlot {
  return (BRAND_ASSET_SLOTS as readonly string[]).includes(value);
}

export function buildBrandAssetUrl(slot: BrandAssetSlot, version: string): string {
  return `${BRAND_ASSET_URL_PREFIX}/${slot}?v=${encodeURIComponent(version)}`;
}

export function createEmptyPublicSiteBranding(): PublicSiteBranding {
  return {
    updatedAt: null,
    assets: {
      logo_light: null,
      logo_dark: null,
      favicon: null,
      email_logo: null,
      og_image: null,
    },
  };
}

export interface SiteBasicSettings {
  siteName: string;
  shortName: string;
  tagline: string;
  description: string;
  copyright: string;
  contactEmail: string;
  contactUrl: string;
  seoTitleTemplate: string;
  seoKeywords: string;
  seoDescription: string;
  updatedAt: string | null;
}

export const DEFAULT_SITE_BASIC_SETTINGS: SiteBasicSettings = {
  siteName: "HelloPit",
  shortName: "HelloPit",
  tagline: "克制秩序与现代互动兼备的技术社区与轻量交易信息平台",
  description: "融合清晰秩序感与流畅实时交互的技术讨论社区与轻量交易信息撮合平台。",
  copyright: "© 2026 HelloPit",
  contactEmail: "",
  contactUrl: "/help#contact",
  seoTitleTemplate: "{title} — {siteName}",
  seoKeywords: "HelloPit,技术社区,开发讨论,轻量交易,独立社区",
  seoDescription: "高信噪比技术讨论、线性楼层沉淀与可信轻量交易信息撮合社区。",
  updatedAt: null,
};

export function createDefaultSiteBasicSettings(): SiteBasicSettings {
  return { ...DEFAULT_SITE_BASIC_SETTINGS };
}

export function formatSeoPageTitle(
  pageTitle: string,
  settings: Pick<SiteBasicSettings, "siteName" | "seoTitleTemplate">
): string {
  const tpl = settings.seoTitleTemplate.trim() || "{title} — {siteName}";
  return tpl
    .replaceAll("{title}", pageTitle)
    .replaceAll("{siteName}", settings.siteName || DEFAULT_SITE_BASIC_SETTINGS.siteName);
}
