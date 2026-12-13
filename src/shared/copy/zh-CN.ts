// HelloPit V1 简体中文集中文案管理基座（不引入多语言 i18n 路由与字典体系）

export const zhCN = {
  site: {
    name: "HelloPit",
    tagline: "克制秩序与现代互动兼备的技术社区与轻量交易信息平台",
  },
  health: {
    ok: "服务运行正常",
    degraded: "服务依赖异常",
  },
  errors: {
    internalError: "服务器内部错误，请稍后重试",
    emailNotVerified: "请先完成邮箱验证后再执行该操作",
    forbidden: "无权执行此操作",
    notFound: "请求的资源不存在",
    invalidUsername: "用户名需为 3–20 位 ASCII 字母、数字或下划线",
  },
} as const;

export type ZhCNCopy = typeof zhCN;
