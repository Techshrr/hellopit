# HelloPit V2.0.0-rc.1 — 最终产品体验、独立设计体系、置顶轮播与全站实时交互整改交付报告

- **工作分支**：`rc/v2.0.0-rc.1`
- **基线范围**：严格执行《HelloPit V2 最终产品体验、独立设计体系与实时交互整改规范》全部七个阶段，保留既有 V1/V2 核心业务逻辑、权限体系、安全边界与数据库兼容性。**本次未合并 `main`，未发布正式 Release，未部署任何生产环境或远程服务器。**

---

## 一、七个实施阶段核心交付汇总

### 第一阶段：独立产品语言体系与全站术语纯净化
- 创建产品语言规范 [PRODUCT-LANGUAGE-GUIDELINES.md](file:///D:/Project/www.hellopit.com/docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md)，正式确立 HelloPit 独立社区内容层级为：**分类 → 版块 → 帖子 → 回复**。
- 全站清理遗留社区与内部领域术语，统一替换为正式中文产品文案：
  - `节点` → `版块`、`附言` → `补充内容`、`赞同数` → `点赞数`、`公开编号` → `编号/会员编号`、`主题` → `帖子`（数据库底层结构与内部 API 标识符保持兼容不变）。
- 同步更新统一文案词典与映射助手：[zh-CN.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/zh-CN.ts)、[labels.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/labels.ts)、[messages/zh-CN.ts](file:///D:/Project/www.hellopit.com/src/shared/i18n/messages/zh-CN.ts) 及全站前台/后台页面组件。
- 静态扫描 `src/app` 与 `src/components` JSX 文本中遗留用户可见术语（`节点`、`附言`、`公开编号`、`赞同数`），结果均为 0 命中。

### 第二阶段：现代排版体系、认证界面与表单体验重塑
- 编写排版与表单设计规范 [TYPOGRAPHY-AND-FORMS.md](file:///D:/Project/www.hellopit.com/docs/design-system/TYPOGRAPHY-AND-FORMS.md)，优化全局中文字体回退、字号比例、行高、表单聚焦光环及验证提示层级（[globals.css](file:///D:/Project/www.hellopit.com/src/app/globals.css)、[tokens.ts](file:///D:/Project/www.hellopit.com/src/design-system/tokens.ts)、[form-field.tsx](file:///D:/Project/www.hellopit.com/src/components/ui/form-field.tsx)、[input.tsx](file:///D:/Project/www.hellopit.com/src/components/ui/input.tsx)）。
- 新增支持可见/隐藏切换的安全密码输入组件 [password-input.tsx](file:///D:/Project/www.hellopit.com/src/components/ui/password-input.tsx)，统一应用于注册、登录、后台登录、密码重置、初始化向导与账户安全设置（[RegisterForm.tsx](file:///D:/Project/www.hellopit.com/src/components/auth/RegisterForm.tsx)、[LoginForm.tsx](file:///D:/Project/www.hellopit.com/src/components/auth/LoginForm.tsx)、[AdminLoginForm.tsx](file:///D:/Project/www.hellopit.com/src/components/auth/AdminLoginForm.tsx)、[ResetPasswordForm.tsx](file:///D:/Project/www.hellopit.com/src/components/auth/ResetPasswordForm.tsx)、[SetupWizardClient.tsx](file:///D:/Project/www.hellopit.com/src/components/auth/SetupWizardClient.tsx)、[SettingsCredentialsPanel.tsx](file:///D:/Project/www.hellopit.com/src/components/auth/SettingsCredentialsPanel.tsx)）。
- 重塑注册页法律同意交互为单一清晰勾选框 `#reg-accept-legal`（一次勾选同步确认《服务条款》《隐私政策》《可接受使用政策》与《Cookie 政策》），并在新标签页打开对应条款不丢失已填表单内容；注册页邀请码标签统一为「注册邀请码」。
- 严格区分普通登录 `/login`（仅邮箱登录，禁止暴露管理员用户名提示）与管理员登录 `/admin/login`。

### 第三阶段：网站基础设置动态化与管理后台九大分区重构
- 扩展动态网站配置体系（[site-branding.ts](file:///D:/Project/www.hellopit.com/src/shared/branding/site-branding.ts)）：支持网站名称、副标题、SEO 标题后缀、SEO 描述、页脚版权与备案文案、公告与动态 5 槽位品牌图片（浅色 LOGO、深色 LOGO、Favicon、邮件 LOGO、分享封面 OG Image）实时热更新与恢复默认，无需重新构建或重启服务。
- 提供网站基本设置接口 [route.ts](file:///D:/Project/www.hellopit.com/src/app/api/v1/admin/branding/settings/route.ts)，自动校验管理员重验证与 CSRF，记录不可篡改 `moderation_logs` 审计，并触发全站布局缓存失效与实时事件广播。
- 重构管理后台信息架构为 **9 大独立分组**（[admin-sections.ts](file:///D:/Project/www.hellopit.com/src/components/admin/admin-sections.ts)、[AdminShell.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminShell.tsx)、[AdminConsoleClient.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminConsoleClient.tsx)、[AdminV2GovernancePanels.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminV2GovernancePanels.tsx)）：
  - 社区与会员运营：`运营概览`、`会员管理`、`社区管理`
  - 商家与交易风控：`商家管理`、`交易管理`
  - 合规、配置与维护：`法律与合规`、`系统设置`、`安全与审计`、`系统维护`（`/admin/updates`）

### 第四阶段：全站置顶与版块置顶聚合轮播体系
- 新增数据库迁移 [0035_pinned_topics_metadata.sql](file:///D:/Project/www.hellopit.com/drizzle/0035_pinned_topics_metadata.sql) 及 Stage B 在线无锁索引/约束校验（[online-migrations.ts](file:///D:/Project/www.hellopit.com/src/shared/db/online-migrations.ts)），扩展 `pin_scope`（`global` / `node`）、`pin_order`、`pinned_at`、`pin_expires_at` 与 `pinned_by_account_id`。
- 实现领域服务 `listPinnedTopics`（[service.ts](file:///D:/Project/www.hellopit.com/src/modules/discussion/service.ts)）与治理接口（[admin/pinned-topics/route.ts](file:///D:/Project/www.hellopit.com/src/app/api/v1/admin/pinned-topics/route.ts)、[topics/pinned/route.ts](file:///D:/Project/www.hellopit.com/src/app/api/v1/topics/pinned/route.ts)），严控个人 Ignore 隐私隔离、版主（仅限所管版块 `node` 置顶）与超级管理员权限边界。
- 定时 Worker 新增 `PIN_EXPIRY_SCAN_JOB_NAME` 到期置顶自动清理任务（[jobs.ts](file:///D:/Project/www.hellopit.com/src/worker/jobs.ts)、[worker/index.ts](file:///D:/Project/www.hellopit.com/src/worker/index.ts)）。
- 打造桌面端与移动端自适应的精简置顶轮播组件 [PinnedTopicCarousel.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/PinnedTopicCarousel.tsx)（支持上一条/下一条、暂停轮播、展开全部模态列表），并确保首页与版块常规信息流对已入轮播置顶帖自动去重，不污染常规列表；设计规范记录于 [PINNED-CAROUSEL.md](file:///D:/Project/www.hellopit.com/docs/design-system/PINNED-CAROUSEL.md)。

### 第五阶段：基于 Redis Pub/Sub + SSE 的全站实时交互体系
- 后端事件总线（[bus.ts](file:///D:/Project/www.hellopit.com/src/shared/realtime/bus.ts)）：
  - 引入 `EPOCH_OFFSET_MS = 1_700_000_000_000` 保证 Redis ZSET 分数严格位于 `Number.MAX_SAFE_INTEGER` 安全精度区间，支持 `Last-Event-ID` 断点增量回放。
  - 修复阻塞隐患：增加 `1500ms` 非阻塞发布预算与 `10s` 失败冷却熔断器，确保任何异常情况下实时事件扇出不拖慢主事务响应；`session.revoked` 敏感事件跳过环形缓存直接下发。
  - 提供社区公共流 `/api/v1/stream/community`（[stream/community/route.ts](file:///D:/Project/www.hellopit.com/src/app/api/v1/stream/community/route.ts)）与私有用户/商家/管理流 `/api/v1/notifications/stream`（[notifications/stream/route.ts](file:///D:/Project/www.hellopit.com/src/app/api/v1/notifications/stream/route.ts)），严格采用「先订阅频道再读取回放缓冲」防止切换瞬时漏事件，实时跟踪当前账号交易授权商家列表并严格排除 `editor`。
- 在全部 8 个写业务模块完成主数据库事务提交后发布领域事件：`discussion`、`engagement`、`moderation`、`identity`、`merchant`、`marketplace`、`notification`、`updater`。
- 前端多路复用客户端（[useRealtimeStream.ts](file:///D:/Project/www.hellopit.com/src/components/realtime/useRealtimeStream.ts)）：同源单标签共享 `EventSource` 实例，支持指数退避重连（1s–15s）、断线兜底轮询（30s）与 `session.revoked` 即时停流；全面接入首页与版块实时列表（[TopicListLiveClient.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/TopicListLiveClient.tsx)）、帖子详情无损草稿增量加载（[TopicThreadClient.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/TopicThreadClient.tsx)）、点赞、通知铃铛、通知中心、每日签到、交易意向工作台、交易详情、商家管理与管理后台。

### 第六阶段：运营核验与完整官方中文文档建设
- 完成 `/setup`、`/login` 与 `/admin/login` 分离、中央邮箱域名白名单、动态品牌模板注入与 RFC 8058 退订、不可变法律政策重签、Docker Compose 卷挂载与 `/admin/updates` 的运维核验。
- 新增与同步更新全套官方中文文档：
  - 更新：[README.md](file:///D:/Project/www.hellopit.com/README.md)、[GLOSSARY.md](file:///D:/Project/www.hellopit.com/GLOSSARY.md)、[AGENTS.md](file:///D:/Project/www.hellopit.com/AGENTS.md)、[CHANGELOG.md](file:///D:/Project/www.hellopit.com/CHANGELOG.md)、[DESIGN-SYSTEM-2.0.md](file:///D:/Project/www.hellopit.com/docs/design-system/DESIGN-SYSTEM-2.0.md)、[0008](file:///D:/Project/www.hellopit.com/docs/adr/0008-globalization-zh-cn-default-and-jurisdiction-gates.md)、[0014](file:///D:/Project/www.hellopit.com/docs/adr/0014-centralized-email-templates-unsubscribe-and-domain-allowlist.md)、[ADMIN-OPERATIONS-GUIDE.md (ops)](file:///D:/Project/www.hellopit.com/docs/ops/ADMIN-OPERATIONS-GUIDE.md)、[V2-DEPLOYMENT-AND-RUNBOOK.md](file:///D:/Project/www.hellopit.com/docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md)。
  - 新增：[PRODUCT-LANGUAGE-GUIDELINES.md](file:///D:/Project/www.hellopit.com/docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md)、[TYPOGRAPHY-AND-FORMS.md](file:///D:/Project/www.hellopit.com/docs/design-system/TYPOGRAPHY-AND-FORMS.md)、[PINNED-CAROUSEL.md](file:///D:/Project/www.hellopit.com/docs/design-system/PINNED-CAROUSEL.md)、[REALTIME-ARCHITECTURE-AND-OPS.md](file:///D:/Project/www.hellopit.com/docs/design/REALTIME-ARCHITECTURE-AND-OPS.md)、[USER-AND-MERCHANT-GUIDE.md](file:///D:/Project/www.hellopit.com/docs/guides/USER-AND-MERCHANT-GUIDE.md)、[ADMIN-OPERATIONS-GUIDE.md (guides)](file:///D:/Project/www.hellopit.com/docs/guides/ADMIN-OPERATIONS-GUIDE.md)、[DEPLOYMENT-AND-ENVIRONMENT.md](file:///D:/Project/www.hellopit.com/docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md)、[EMAIL-ALLOWLIST-AND-TEMPLATES.md](file:///D:/Project/www.hellopit.com/docs/ops/EMAIL-ALLOWLIST-AND-TEMPLATES.md)、[LEGAL-PRIVACY-BACKUP-UPGRADE-SECURITY.md](file:///D:/Project/www.hellopit.com/docs/ops/LEGAL-PRIVACY-BACKUP-UPGRADE-SECURITY.md)、[API-MIGRATIONS-AND-DEV-GUIDE.md](file:///D:/Project/www.hellopit.com/docs/dev/API-MIGRATIONS-AND-DEV-GUIDE.md)。

### 第七阶段：富数据视觉审查与五项细节修缮
针对全站 17 张双主题（亮色/暗色）与双视口（1440px / 390px）实拍截图逐一审视后，修复以下 5 项界面细节并完成对应 5 张截图的重采核验：
1. [community.tsx](file:///D:/Project/www.hellopit.com/src/components/business/community.tsx)：在全局首页常规列表中，若帖子仅为特定版块置顶（`pinScope === "node" && showNodeBadge`），不再在全局信息流中显示「置顶」徽章，避免误解。
2. [merchants/[slug]/page.tsx](file:///D:/Project/www.hellopit.com/src/app/merchants/[slug]/page.tsx)：将商家主页名下公开主题的「节点：」统一修正为「版块：」。
3. [TransactionDetailClient.tsx](file:///D:/Project/www.hellopit.com/src/components/marketplace/TransactionDetailClient.tsx)：裁剪价格快照 `priceAmountSnapshot` 尾部多余 `.00000000` 零尾，正确显示如 `2400 CNY`。
4. [PinnedTopicCarousel.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/PinnedTopicCarousel.tsx)：在 390px 窄屏下隐藏「上一条置顶」与「暂停轮播」按钮（保留下一条与全部清单入口），为置顶帖子标题留出充足展示宽度。
5. [AdminUpdatesClient.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminUpdatesClient.tsx)：将更新通道与上次检查状态（`stable` / `ok` / `error`）全部映射为中文文案（`稳定通道`、`成功`、`失败`），消除管理员界面裸英文枚举。

---

## 二、17 张实拍视觉验收截图清单

保存目录：[docs/rc/v2.0.0-rc.1/final-product-experience-screenshots/](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/final-product-experience-screenshots)

| 序号 | 文件名 | 大小 (Bytes) | 覆盖页面与视口/主题 |
|---|---|---|---|
| 01 | `01-home-desktop-1440-light.png` | 113,362 | 首页置顶轮播与混合信息流（1440px 亮色，已重采复验） |
| 02 | `02-home-desktop-1440-dark.png` | 171,523 | 首页置顶轮播与混合信息流（1440px 暗色） |
| 03 | `03-node-hardware-carousel-1440-light.png` | 95,701 | 交易版块页置顶轮播与列表去重（1440px 亮色） |
| 04 | `04-topic-detail-desktop-1440-light.png` | 206,909 | 帖子详情、楼层、代码块高亮与引用（1440px 亮色） |
| 05 | `05-topic-detail-desktop-1440-dark.png` | 204,528 | 帖子详情与无弹窗自然回复框（1440px 暗色） |
| 06 | `06-register-single-consent-1440-light.png` | 42,107 | 注册页单勾选法律同意与密码显隐（1440px 亮色） |
| 07 | `07-login-desktop-1440-light.png` | 32,687 | 普通用户邮箱登录页（1440px 亮色） |
| 08 | `08-admin-login-1440-dark.png` | 36,933 | 独立管理员登录入口（1440px 暗色） |
| 09 | `09-merchant-profile-1440-light.png` | 130,896 | 企业商家公开主页与信誉概览（1440px 亮色，已重采复验） |
| 10 | `10-home-mobile-390-light.png` | 53,625 | 首页移动端响应式与轮播按钮精简（390px 亮色，已重采复验） |
| 11 | `11-topic-detail-mobile-390-dark.png` | 66,524 | 帖子详情移动端响应式（390px 暗色） |
| 12 | `12-transaction-detail-1440-light.png` | 226,043 | 交易详情工作台、联系方式与进度（1440px 亮色，已重采复验） |
| 13 | `13-admin-overview-1440-light.png` | 94,117 | 管理后台 9 分区导航与运营概览（1440px 亮色） |
| 14 | `14-admin-community-pinned-1440-dark.png` | 100,542 | 管理后台社区管理与置顶管控（1440px 暗色） |
| 15 | `15-admin-settings-branding-1440-light.png` | 87,924 | 管理后台系统设置与 5 槽位品牌资产（1440px 亮色） |
| 16 | `16-admin-updates-1440-light.png` | 99,673 | 在线更新与维护中心中文通道状态（1440px 亮色，已重采复验） |
| 17 | `17-admin-mobile-390-light.png` | 38,298 | 管理后台移动端响应式抽屉导航（390px 亮色） |

---

## 三、最终冻结态实测验证结果

所有测试均在干净隔离的本地 Docker 测试容器（`postgres_test` 55432 + `redis_test` 56379）中串行执行，对应最终冻结代码与测试套件状态（**0 失败、0 跳过、0 警告**）：

| 验证项目 | 命令 | 实测结果 | 耗时 |
|---|---|---|---|
| 多语种字典基线校验 | `pnpm i18n:check` | **通过**（`zh-CN` 48 基准键，0 报错） | — |
| TypeScript 全量类型检查 | `pnpm typecheck` | **通过**（0 错误） | — |
| ESLint 模块边界与代码规范检查 | `pnpm lint` | **通过**（0 错误、0 警告） | — |
| Next.js 生产构建 | `pnpm build` | **通过**（全路由编译与静态页生成成功） | 55s（含前置 3 项静态检查） |
| 全量 Vitest（单元 + PG/Redis 集成 + 真实 Next HTTP） | `pnpm test` | **95 / 95 文件、185 / 185 用例全部通过**（0 失败、0 跳过） | 466.27s |
| 全量 Playwright 真实浏览器 E2E 回归 | `pnpm exec playwright test` | **19 / 19 用例全部通过**（覆盖 V1 关键路径、V2 关键路径、UI/UX 专项、双浏览器 SSE 与置顶轮播；0 失败、0 跳过） | 1.1m |

---

## 四、未执行项与后续建议

- **未执行项**：未合并至 `main` 分支，未打正式发布 Tag，未推送生产镜像，未向任何生产环境或远程 Staging 服务器部署。
- **交付状态**：所有代码、数据库迁移、官方文档、视觉截图与全量回归验证均已在 `rc/v2.0.0-rc.1` 分支收敛完毕，可按后续发布安排进行候选服务器部署验证。
