/**
 * HelloPit Design System 2.0 — 唯一设计变量（Design Tokens）字典。
 * 供组件 Showcase 文档可视化展示、TypeScript 约束与 CSS Variables 一致性校核共用。
 */

export interface ColorTokenSpec {
  name: string;
  cssVar: string;
  light: string;
  dark: string;
  usage: string;
}

export const COLOR_TOKENS: readonly ColorTokenSpec[] = [
  { name: "Background", cssVar: "--hp-bg", light: "#F6F5F1", dark: "#111312", usage: "暖石纸感页面底层画布背景" },
  { name: "Surface", cssVar: "--hp-surface", light: "#FFFFFF", dark: "#181B1A", usage: "主内容卡片与阅读区域表面" },
  { name: "Surface Secondary", cssVar: "--hp-surface-secondary", light: "#EFECE6", dark: "#222625", usage: "次级区块、徽章底层、代码块顶栏" },
  { name: "Elevated Surface", cssVar: "--hp-surface-elevated", light: "#FFFFFF", dark: "#202423", usage: "弹窗、下拉菜单、浮层、抽屉" },
  { name: "Primary Text", cssVar: "--hp-text-primary", light: "#17191C", dark: "#EDEEEB", usage: "标题、正文主文字（对比度 > 14:1）" },
  { name: "Secondary Text", cssVar: "--hp-text-secondary", light: "#474D57", dark: "#B7BDB8", usage: "次要说明、卡片副内容（对比度 > 7:1）" },
  { name: "Muted Text", cssVar: "--hp-text-muted", light: "#5F6672", dark: "#959E98", usage: "时间戳、占位提示、元信息（对比度 > 5.4:1）" },
  { name: "Border", cssVar: "--hp-border", light: "#DFDCD4", dark: "#2C3230", usage: "容器主边框与表单描边" },
  { name: "Divider", cssVar: "--hp-divider", light: "#ECE9E2", dark: "#232826", usage: "列表行与模块内部分割线" },
  { name: "Primary", cssVar: "--hp-primary", light: "#143A36", dark: "#E5ECE9", usage: "深松青主行动按钮背景" },
  { name: "Secondary", cssVar: "--hp-secondary", light: "#EFECE6", dark: "#222625", usage: "次级操作按钮与辅助标签" },
  { name: "Accent", cssVar: "--hp-accent", light: "#0F6A61", dark: "#3FB8A8", usage: "HelloPit 深松青品牌焦点高亮、交互链接与选中态" },
  { name: "Success", cssVar: "--hp-success-fg", light: "#047857", dark: "#6EE7B7", usage: "成功、已认证、已成交状态（配背景与边框）" },
  { name: "Warning", cssVar: "--hp-warning-fg", light: "#9A4109", dark: "#FCD34D", usage: "待处理、交易节点、注意事项提醒（>= 6:1）" },
  { name: "Error", cssVar: "--hp-error-fg", light: "#B91C1C", dark: "#FCA5A5", usage: "校验错误、危险操作、争议/封禁警示" },
  { name: "Badge Danger", cssVar: "--hp-badge-danger-bg", light: "#DC2626", dark: "#DC2626", usage: "未读计数等实心警示徽标底色（配白字）" },
  { name: "Info", cssVar: "--hp-info-fg", light: "#0369A1", dark: "#7DD3FC", usage: "系统提示、中立公告与进度信息" },
  { name: "Focus Ring", cssVar: "--hp-focus", light: "#0F6A61", dark: "#3FB8A8", usage: "键盘 Focus-Visible 外环" },
  { name: "Hover Surface", cssVar: "--hp-surface-hover", light: "#E8E4DC", dark: "#292E2D", usage: "列表项与幽灵按钮悬停背景" },
  { name: "Active Surface", cssVar: "--hp-surface-active", light: "#DFD9CE", dark: "#323836", usage: "按下与当前激活项背景" },
  { name: "Disabled Surface", cssVar: "--hp-disabled-bg", light: "#EFECE6", dark: "#1C201F", usage: "禁用控件背景（配 --hp-disabled-fg）" },
] as const;

export const TYPOGRAPHY_TOKENS = {
  fontFamily: {
    sans: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", Roboto, sans-serif',
    mono: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace',
  },
  scale: [
    { role: "页面主标题 (Page Title)", token: "--hp-text-page-title", size: "1.5rem–1.75rem (24–28px)", lineHeight: "1.3", weight: "600–700", tracking: "-0.02em" },
    { role: "模块标题 (Section)", token: "--hp-text-section", size: "1.125rem–1.25rem (18–20px)", lineHeight: "1.4", weight: "600", tracking: "-0.015em" },
    { role: "卡片 / 帖子标题", token: "--hp-text-card-title", size: "0.9375rem–1.125rem (15–18px)", lineHeight: "1.45", weight: "500–600", tracking: "-0.01em" },
    { role: "正文内容 (Body)", token: "--hp-text-body", size: "0.875rem–1rem (14–16px)", lineHeight: "1.65–1.75", weight: "400", tracking: "0" },
    { role: "表单字段标签 (Form Label)", token: "--hp-text-form-label", size: "0.875rem (14px)", lineHeight: "1.4", weight: "500", tracking: "0" },
    { role: "输入框文字与占位符", token: "--hp-text-input", size: "0.875rem (14px)", lineHeight: "1.5", weight: "400", tracking: "0" },
    { role: "辅助与校验提示", token: "--hp-text-helper", size: "0.75rem–0.8125rem (12–13px)", lineHeight: "1.5", weight: "400", tracking: "0" },
    { role: "按钮文字", token: "--hp-text-button", size: "0.875rem (14px)", lineHeight: "1.2", weight: "500", tracking: "0" },
    { role: "元信息与徽章", token: "--hp-text-meta", size: "0.6875rem–0.8125rem (11–13px)", lineHeight: "1.35", weight: "400–500", tracking: "0" },
  ],
} as const;

export const SPACING_AND_SIZE_TOKENS = {
  spacingScale: [
    { token: "1", value: "0.25rem (4px)" },
    { token: "2", value: "0.5rem (8px)" },
    { token: "3", value: "0.75rem (12px)" },
    { token: "4", value: "1rem (16px)" },
    { token: "5", value: "1.25rem (20px)" },
    { token: "6", value: "1.5rem (24px)" },
    { token: "8", value: "2rem (32px)" },
  ],
  componentHeights: {
    xs: "1.75rem (28px)",
    sm: "2rem (32px)",
    md: "2.25rem (36px)",
    lg: "2.5rem (40px)",
    header: "3.25rem (52px)",
  },
  layout: {
    communityMaxWidth: "76rem (1216px)",
    adminMaxWidth: "85rem (1360px)",
    authMaxWidth: "28rem (448px)",
    sidebarWidth: "18rem (288px)",
    adminSidebarWidth: "14.5rem (232px)",
  },
  radius: {
    sm: "0.25rem (4px)",
    md: "0.375rem (6px)",
    lg: "0.5rem (8px)",
    xl: "0.75rem (12px)",
    full: "9999px",
  },
  iconSizes: {
    xs: "12px",
    sm: "14px",
    md: "16px",
    lg: "20px",
  },
  avatarSizes: {
    xs: "20px",
    sm: "28px",
    md: "36px",
    lg: "48px",
  },
  zIndex: {
    stickyHeader: 30,
    dropdown: 40,
    drawer: 45,
    modal: 50,
    toast: 60,
  },
} as const;

export const MOTION_TOKENS = {
  duration: {
    instant: "100ms",
    fast: "150ms",
    normal: "200ms",
    panel: "240ms",
  },
  easing: {
    standard: "cubic-bezier(0.23, 1, 0.32, 1)",
    exit: "cubic-bezier(0.4, 0, 1, 1)",
  },
} as const;

export const BREAKPOINTS = {
  mobile: "390px (基准移动视口)",
  sm: "640px",
  md: "768px (基准平板视口)",
  lg: "1024px",
  xl: "1280px",
  desktop: "1440px (基准桌面视口)",
} as const;
