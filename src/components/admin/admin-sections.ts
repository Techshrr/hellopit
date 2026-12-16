export type AdminSectionKey =
  | "overview"
  | "users"
  | "community"
  | "merchants"
  | "trade"
  | "settings"
  | "audit";

export interface AdminSectionMeta {
  key: AdminSectionKey | "updates";
  href: string;
  label: string;
  shortLabel: string;
  description: string;
  group: string;
}

export const ADMIN_SECTIONS: readonly AdminSectionMeta[] = [
  {
    key: "overview",
    href: "/admin?section=overview",
    label: "运营概览",
    shortLabel: "概览",
    description: "核心待办统计、密码重验证与治理功能直达入口",
    group: "运营与治理",
  },
  {
    key: "users",
    href: "/admin?section=users",
    label: "用户管理",
    shortLabel: "用户",
    description: "版主委任、信任等级手动覆盖、注册邀请与账号封禁",
    group: "运营与治理",
  },
  {
    key: "community",
    href: "/admin?section=community",
    label: "社区治理",
    shortLabel: "社区",
    description: "首页分类、社区节点编排与交易开放属性配置",
    group: "运营与治理",
  },
  {
    key: "merchants",
    href: "/admin?section=merchants",
    label: "商家管理",
    shortLabel: "商家",
    description: "商家认证审核队列、经营状态切换与失联所有者恢复",
    group: "市场与风控",
  },
  {
    key: "trade",
    href: "/admin?section=trade",
    label: "交易治理",
    shortLabel: "交易",
    description: "交易异常举报联动处置、评价隐藏与地区准入开关",
    group: "市场与风控",
  },
  {
    key: "settings",
    href: "/admin?section=settings",
    label: "系统设置",
    shortLabel: "设置",
    description: "网站品牌资产、系统策略参数、邮箱白名单、法律政策与隐私请求",
    group: "系统配置与审计",
  },
  {
    key: "audit",
    href: "/admin?section=audit",
    label: "安全审计",
    shortLabel: "审计",
    description: "全站不可篡改治理审计日志检索与合规留痕",
    group: "系统配置与审计",
  },
  {
    key: "updates",
    href: "/admin/updates",
    label: "在线升级",
    shortLabel: "升级",
    description: "签名清单验签、制品校验、数据库迁移与回滚",
    group: "系统配置与审计",
  },
];

const VALID_SECTION_KEYS = new Set<string>([
  "overview",
  "users",
  "community",
  "merchants",
  "trade",
  "settings",
  "audit",
]);

export function parseAdminSection(raw?: string | string[]): AdminSectionKey {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value && VALID_SECTION_KEYS.has(value)) {
    return value as AdminSectionKey;
  }
  return "overview";
}
