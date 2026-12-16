export type AdminSectionKey =
  | "overview"
  | "users"
  | "community"
  | "merchants"
  | "trade"
  | "compliance"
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
    description: "核心待办统计、管理员身份重验证与高频管理直达入口",
    group: "社区与会员运营",
  },
  {
    key: "users",
    href: "/admin?section=users",
    label: "会员管理",
    shortLabel: "会员",
    description: "版主委任与撤销、信任等级手动覆盖、注册邀请码与账号封禁",
    group: "社区与会员运营",
  },
  {
    key: "community",
    href: "/admin?section=community",
    label: "社区管理",
    shortLabel: "社区",
    description: "一级分类、社区版块、交易开放开关与全站/版块置顶帖管理",
    group: "社区与会员运营",
  },
  {
    key: "merchants",
    href: "/admin?section=merchants",
    label: "商家管理",
    shortLabel: "商家",
    description: "商家认证审核队列、经营状态管控与企业失联所有者恢复",
    group: "商家与交易风控",
  },
  {
    key: "trade",
    href: "/admin?section=trade",
    label: "交易管理",
    shortLabel: "交易",
    description: "交易异常举报联动处置、帖子警示冻结与违规交易评价治理",
    group: "商家与交易风控",
  },
  {
    key: "compliance",
    href: "/admin?section=compliance",
    label: "法律与合规",
    shortLabel: "合规",
    description: "法律政策不可变版本发布、地区准入策略与隐私请求处置队列",
    group: "合规、配置与维护",
  },
  {
    key: "settings",
    href: "/admin?section=settings",
    label: "系统设置",
    shortLabel: "设置",
    description: "网站基本信息与 SEO、5 槽位品牌视觉资产、运行参数与邮箱白名单",
    group: "合规、配置与维护",
  },
  {
    key: "audit",
    href: "/admin?section=audit",
    label: "安全与审计",
    shortLabel: "审计",
    description: "高敏操作重验证门禁与全站不可篡改治理审计日志检索",
    group: "合规、配置与维护",
  },
  {
    key: "updates",
    href: "/admin/updates",
    label: "系统维护",
    shortLabel: "维护",
    description: "系统版本状态、在线升级验签、自动备份、两阶段迁移与回滚",
    group: "合规、配置与维护",
  },
];

const VALID_SECTION_KEYS = new Set<string>([
  "overview",
  "users",
  "community",
  "merchants",
  "trade",
  "compliance",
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
