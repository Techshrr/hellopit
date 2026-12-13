// HelloPit V1 简体中文集中文案管理基座（不引入多语言 i18n 路由与字典体系）

export const zhCN = {
  site: {
    name: "HelloPit",
    tagline: "克制秩序与现代互动兼备的技术社区与轻量交易信息平台",
  },
  nav: {
    allTabs: "全部",
    searchPlaceholder: "搜索 Topic 或 Node (按 / 聚焦)",
    login: "登录",
    register: "注册",
    themeLight: "亮色",
    themeDark: "暗黑",
    shortcutsHint: "快捷键：/ 搜索 · j/k 移动 · r 回复",
  },
  sidebar: {
    welcomeTitle: "加入 HelloPit",
    welcomeDesc: "高信噪比线性讨论与 TL3+ 轻量交易信息撮合。",
    checkinPlaceholder: "每日签到将在互动模块上线后启用",
    nodesTitle: "Node 导航",
    hotTopicsTitle: "今日热议",
    hotTopicsEmpty: "Topic 讨论流将在核心讨论切片上线后展示",
  },
  taxonomy: {
    emptyTabs: "暂未配置公开 Tab 与 Node",
    tradeEnabledBadge: "交易节点",
    allNodesInTab: "当前频道 Node",
    topicListPlaceholderTitle: "讨论主题列表",
    topicListPlaceholderDesc: "已就绪接收线性 Topic 与 Trade Topic 数据流。",
    backHome: "返回首页",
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
  auth: {
    loginTitle: "登录 HelloPit",
    loginDesc: "使用已注册的邮箱与密码登录社区账户。",
    registerTitle: "注册 HelloPit 账户",
    registerDesc: "注册后需完成邮箱验证方可参与发帖、回复与社区互动。",
    resetTitle: "找回或重置密码",
    resetRequestDesc: "输入您注册时绑定并已验证的邮箱，我们将发送一次性重置链接。",
    resetConfirmDesc: "请输入新的账户密码；重置成功后所有既有登录会话将立即失效。",
    emailLabel: "邮箱地址",
    usernameLabel: "用户名（3–20 位 ASCII 字母、数字或下划线）",
    passwordLabel: "密码（至少 8 位）",
    newPasswordLabel: "设置新密码（至少 8 位）",
    turnstileLabel: "人机验证令牌",
    submitLogin: "登录",
    submitRegister: "提交注册",
    submitResetRequest: "发送重置邮件",
    submitResetConfirm: "确认重置密码",
    forgotPasswordLink: "忘记密码？",
    goToRegister: "还没有账号？去注册",
    goToLogin: "已有账号？去登录",
  },
} as const;

export type ZhCNCopy = typeof zhCN;
