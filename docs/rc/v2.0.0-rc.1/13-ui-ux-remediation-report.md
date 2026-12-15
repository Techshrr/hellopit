# HelloPit v2.0.0-rc.1 全站 UI/UX 产品级整改验收报告

- **目标版本基线**：`v2.0.0-rc.1`（分支 `rc/v2.0.0-rc.1`，严守不动 `main` 分支 `e7e5977` 纪律）
- **设计基准**：V2EX 克制高信息密度秩序感 × NodeSeek 现代高互动反馈；严格遵守 V1/V2 全部既定产品决策（Q1–Q23 / V2 Q1–Q17 / ADR-0001–0015）
- **验证环境**：本地隔离 PostgreSQL (`55432`) + Redis (`56379`) 测试容器 + Next.js 16.5.1 生产模式服务端

---

## 一、核心整改成果总览

### 1. 全站统一语言与设计系统（Package A）
- **首阶段 UI 仅保留简体中文**：移除页眉 `<LocaleToggle />` 与个人中心 `<select data-testid="preferences-locale-select">` 语言切换 UI，前端设置提交锁定 `locale: "zh-CN"`；同时保留底层 `src/shared/i18n/*` 与 `/api/v1/locale` 服务端回退契约以确保既有后端与 HTTP 回归兼容。
- **CSS 变量主题体系与分层规范（[src/app/globals.css](file:///D:/Project/www.hellopit.com/src/app/globals.css)）**：重建完整的日间 / 夜间语义变量（`--hp-bg`、`--hp-surface`、`--hp-surface-subtle`、`--hp-border*`、`--hp-text*`、`--hp-accent*`、`--hp-code-*`），并将 `.hp-btn*` 与 `.hp-input` 规范放入 `@layer components`，彻底避免在 Tailwind CSS v4 中覆盖 `hidden` / `md:hidden` / `lg:inline-flex` 等响应式隐藏工具类；禁用任何 `transition: all`，补全 `:focus-visible` 焦点环与高对比度文本选区。
- **全站统一简体中文状态字典（[src/shared/copy/labels.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/labels.ts)）**：统一收敛交易类型、交易主题状态、交易意向状态、交易工作台五态、商家主体类型/经营状态/团队角色、账号角色、更新任务状态、举报状态、隐私请求状态与双盲评价倾向等中文展示文案。

### 2. 公共布局、页眉、侧边栏与页脚（Package B）
- **页眉统一与移动端防溢出（[SiteShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/SiteShell.tsx)、[ThemeToggle.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/ThemeToggle.tsx)、[UserMenu.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/UserMenu.tsx)、[NotificationBell.tsx](file:///D:/Project/www.hellopit.com/src/components/notification/NotificationBell.tsx)）**：
  - 统一顶部按钮高度（`h-8`）、矢量图标与悬停质感，消除超链接下划线杂乱及按钮高低错位。
  - 登录用户通过 `<UserMenu>` 下拉菜单收拢「个人主页 / 个人中心 / 交易意向 / 交易记录 / 商家中心」与条件式治理入口，仅 `moderator`/`admin` 展示对应管理入口。
  - 390px 移动端页眉按响应式精简文字宽度，彻底解决已登录态横向溢出问题。
- **侧边栏真实数据与隐私隔离**：接入真实热议榜（`listTopics(..., { sort: "hot", tabSlug: activeTabSlug, excludeTopicIds })`），对已登录用户严格过滤其个人 Ignore 主题，并在节点筛选页保持专注展示（不混入跨节点热帖）。
- **完整 4 栏商业级页脚与公共信息页（[SiteFooter.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/SiteFooter.tsx)、[/about](file:///D:/Project/www.hellopit.com/src/app/about/page.tsx)、[/help](file:///D:/Project/www.hellopit.com/src/app/help/page.tsx)）**：补齐社区与市场、帮助与支持、法律与合规政策（链接至 8 项正式法律页面）、联系方式及免责版权声明，真实创建 `/about` 与 `/help` 页面。

### 3. 认证链路拆分与注册合规闭环（Package C）
- **普通登录（[/login](file:///D:/Project/www.hellopit.com/src/app/login/page.tsx)）与管理员独立登录（[/admin/login](file:///D:/Project/www.hellopit.com/src/app/admin/login/page.tsx)）分离**：居中轻量认证外壳 `<AuthShell>`，`/login` 仅保留邮箱 + 密码及 GitHub OAuth，彻底清除管理员用户名输入提示；`/admin/login` 为受限超级管理员专用登录入口并做角色兜底拦截。
- **增强注册体验与法律审计（[/register](file:///D:/Project/www.hellopit.com/src/app/register/page.tsx)、[/api/v1/auth/register/send-code](file:///D:/Project/www.hellopit.com/src/app/api/v1/auth/register/send-code/route.ts)、[/api/v1/auth/register](file:///D:/Project/www.hellopit.com/src/app/api/v1/auth/register/route.ts)）**：
  - 支持发送 6 位邮箱验证码（严格前置全站中央邮箱白名单、IP 限频、60 秒冷却与防枚举静默、Redis SHA-256 10 分钟有效期），输入正确验证码注册即自动激活邮箱。
  - 增加二次确认密码校验。
  - 增加**默认不勾选**且可点击查看的《服务条款》与《隐私政策》勾选框，服务端 `requireLegalConsent` 强校验未同意返回 `400 LEGAL_CONSENT_REQUIRED`，同意后写入 `legal_acceptances` 不可篡改审计存证；同时向后兼容现有 HTTP 注册测试。
- **找回密码页（[/reset-password](file:///D:/Project/www.hellopit.com/src/app/reset-password/page.tsx)）**：对齐独立居中卡片风格与一致错误提示。

### 4. 核心阅读、代码高亮与自然回复交互（Package D）
- **纯 TS 零依赖安全代码高亮（[src/shared/markdown/highlight.ts](file:///D:/Project/www.hellopit.com/src/shared/markdown/highlight.ts)、[markdown.ts](file:///D:/Project/www.hellopit.com/src/modules/discussion/markdown.ts)、[MarkdownContent.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/MarkdownContent.tsx)）**：
  - 在 `sanitize-html` 白名单净化**之前**运行单遍 HTML 转义词法高亮（支持关键字/大写 SQL 关键字/类型/字符串/数字/注释/函数/运算符），保持既有 `<pre class="hp-code"><code class="language-...">` 契约且零 XSS 绕过。
  - 客户端渲染器自动为代码块挂载顶栏语言名称与一键「复制代码」反馈按钮，长代码块严格横向滚动不撑破主容器。
- **列表与详情阅读（[TopicListRows.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/TopicListRows.tsx)、[TopicThreadClient.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/TopicThreadClient.tsx)、[TradeTopicCard.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/TradeTopicCard.tsx)）**：
  - 回复区替换为自然「回复此楼」按钮，点击自动聚焦回复框、显示被回复楼层提示条并预置 `#楼层 @作者 ` 引用前缀；回复编辑/附言改用内联抽屉表单，淘汰生硬的 `window.prompt`。
  - 维持跨页 `#floor` 引用上下文浮层预览（`aria-label="引用上下文浮层预览"`）与「跳转至 #N」按钮。

### 5. 用户中心、商家系统与交易工作台（Package E）
- 升级 [settings/page.tsx](file:///D:/Project/www.hellopit.com/src/app/settings/page.tsx)、[u/[username]/page.tsx](file:///D:/Project/www.hellopit.com/src/app/u/[username]/page.tsx)、[TradeIntentsWorkspace.tsx](file:///D:/Project/www.hellopit.com/src/components/marketplace/TradeIntentsWorkspace.tsx)、[TransactionDetailClient.tsx](file:///D:/Project/www.hellopit.com/src/components/marketplace/TransactionDetailClient.tsx)、[merchants/[slug]/page.tsx](file:///D:/Project/www.hellopit.com/src/app/merchants/[slug]/page.tsx)、[merchants/[slug]/manage/page.tsx](file:///D:/Project/www.hellopit.com/src/app/merchants/[slug]/manage/page.tsx)、[MerchantManageClient.tsx](file:///D:/Project/www.hellopit.com/src/components/merchant/MerchantManageClient.tsx)、[NewMerchantClient.tsx](file:///D:/Project/www.hellopit.com/src/components/merchant/NewMerchantClient.tsx)、[DailyCheckinCard.tsx](file:///D:/Project/www.hellopit.com/src/components/engagement/DailyCheckinCard.tsx)、[moderation/my-reports/page.tsx](file:///D:/Project/www.hellopit.com/src/app/moderation/my-reports/page.tsx) 等页面，全面清除开发代号噪声与生硬英文枚举标签，全面保持五态状态机、受控联系方式披露及双盲评价策略不变。

### 6. 独立管理后台体系（Package F）
- **独立 `<AdminShell>`（[AdminShell.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminShell.tsx)、[/admin](file:///D:/Project/www.hellopit.com/src/app/admin/page.tsx)、[/admin/updates](file:///D:/Project/www.hellopit.com/src/app/admin/updates/page.tsx)）**：
  - 后台管理界面与前台社区 `<SiteShell>` 彻底剥离，不再展示社区分类、热议、签到栏与页脚，改用专属管理顶栏 + 可收起左侧分区导航栏 + 390px 移动端横向快捷导航条。
  - 匿名访问 `/admin` 与 `/admin/updates` 统一安全重定向 `/admin/login`；已登录非 Admin 访问仅返回 403 提示且不暴露后台菜单。
  - `/admin` 顶部新增实查运营指标卡（启用邮箱白名单域名、待处理商家认证申请、待处置隐私权利请求、待核查异常举报），并优化 [AdminConsoleClient.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminConsoleClient.tsx)、[AdminV2GovernancePanels.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminV2GovernancePanels.tsx) 与 [AdminUpdatesClient.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminUpdatesClient.tsx) 的中文标题、状态字典与暗黑模式对比度。

---

## 二、禁止扩展项核对

按 `docs/product/v2/PRD.md` 与整改边界确认，以下未经批准能力**严格未引入**：
- 无「友情链接 / 赞助商目录」链接或页面（仅在公共页脚提供真实有效的社区、帮助与法律链接）。
- 无站内支付、资金托管、余额钱包、担保赔付。
- 无全站通用私信 / 实时聊天窗口。
- 无 Giveaway / 抽奖或 Member Block 屏蔽系统。
- 无外链中转中间页。

---

## 三、完整实测验证记录（全部于最终冻结代码后实际执行）

| 验证项 | 执行命令 | 实测结果 |
|---|---|---|
| 词典完整性检查 | `pnpm i18n:check` | **通过**（zh-CN 48 键，0 错误） |
| TypeScript 类型检查 | `pnpm typecheck` | **通过**（0 errors） |
| ESLint 模块边界与代码规范 | `pnpm lint` | **通过**（0 errors，0 warnings） |
| Next.js 生产构建 | `pnpm build` | **通过**（exit code 0） |
| Vitest 全量单测/集成/HTTP | `docker compose -f docker-compose.test.yml exec -T redis_test redis-cli FLUSHALL && pnpm test` | **92/92 测试文件通过，180/180 用例通过，0 失败**（450.33s，含新增 `markdown-highlight.unit.test.ts` 与 `auth-register-consent-code.http.test.ts`） |
| Playwright 全量浏览器 E2E | `docker compose -f docker-compose.test.yml exec -T redis_test redis-cli FLUSHALL && pnpm exec playwright test --reporter=list` | **13/13 全部通过，0 失败**（42.0s，含 V1 5 条、V2 5 条及 `ui-remediation.spec.ts` 3 条） |

---

## 四、多视口多主题实机截图与 DOM/网络巡检结果

所有 21 张最终截图保存于 `docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/`，在独立测试库 + 生产模式 Next.js 服务上采集，并通过 `read_file` 对关键亮/暗/桌面/移动端截图完成人工目视核验：

| 序号 | 截图文件 | 路由 | 视口 / 主题 | Console / Page / HTTP>=400 / 横向溢出 | 体积 (Bytes) |
|---|---|---|---|---|---|
| 01 | [01-home-desktop-1440-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/01-home-desktop-1440-light.png) | `/` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 101,733 |
| 02 | [02-home-desktop-1440-dark.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/02-home-desktop-1440-dark.png) | `/` | 1440×900 暗黑 | 0 / 0 / 0 / 无 | 101,901 |
| 03 | [03-home-desktop-1280-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/03-home-desktop-1280-light.png) | `/` | 1280×800 亮色 | 0 / 0 / 0 / 无 | 93,791 |
| 04 | [04-home-tablet-768-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/04-home-tablet-768-light.png) | `/` | 768×1024 亮色 | 0 / 0 / 0 / 无 | 84,780 |
| 05 | [05-home-mobile-390-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/05-home-mobile-390-light.png) | `/` | 390×844 亮色 | 0 / 0 / 0 / 无 | 52,301 |
| 06 | [06-login-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/06-login-desktop-1440.png) | `/login` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 31,073 |
| 07 | [07-admin-login-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/07-admin-login-desktop-1440.png) | `/admin/login` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 34,680 |
| 08 | [08-register-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/08-register-desktop-1440.png) | `/register` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 45,330 |
| 09 | [09-reset-password-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/09-reset-password-desktop-1440.png) | `/reset-password` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 26,839 |
| 10 | [10-topic-code-desktop-1440-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/10-topic-code-desktop-1440-light.png) | `/t/<publicId>` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 134,531 |
| 11 | [11-topic-code-desktop-1440-dark.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/11-topic-code-desktop-1440-dark.png) | `/t/<publicId>` | 1440×900 暗黑 | 0 / 0 / 0 / 无 | 134,581 |
| 12 | [12-topic-code-mobile-390-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/12-topic-code-mobile-390-light.png) | `/t/<publicId>` | 390×844 亮色 | 0 / 0 / 0 / 无 | 59,035 |
| 13 | [13-merchant-profile-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/13-merchant-profile-desktop-1440.png) | `/merchants/<slug>` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 111,327 |
| 14 | [14-transaction-detail-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/14-transaction-detail-desktop-1440.png) | `/transactions/<id>` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 111,377 |
| 15 | [15-settings-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/15-settings-desktop-1440.png) | `/settings` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 95,514 |
| 16 | [16-admin-console-desktop-1440-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/16-admin-console-desktop-1440-light.png) | `/admin` | 1440×900 亮色 | 1* / 0 / 0 / 无 | 103,230 |
| 17 | [17-admin-console-desktop-1440-dark.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/17-admin-console-desktop-1440-dark.png) | `/admin` | 1440×900 暗黑 | 0 / 0 / 0 / 无 | 103,936 |
| 18 | [18-admin-updates-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/18-admin-updates-desktop-1440.png) | `/admin/updates` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 105,465 |
| 19 | [19-admin-mobile-390.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/19-admin-mobile-390.png) | `/admin` | 390×844 亮色 | 0 / 0 / 0 / 无 | 43,661 |
| 20 | [20-about-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/20-about-desktop-1440.png) | `/about` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 120,530 |
| 21 | [21-help-desktop-1440.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/ui-remediation-screenshots/21-help-desktop-1440.png) | `/help` | 1440×900 亮色 | 0 / 0 / 0 / 无 | 117,383 |

> 注 *：第 16 项 `/admin` 仅出现 1 次浏览器自动请求 `/favicon.ico` 404 console 记录（站点使用 `/icon.svg` 作为图标），`pageErrors` 与有效接口/资源 `httpErrors` 均为 0。

---

## 五、Staging 服务器资产本地保留声明

在您计划销毁测试服务器前，原 Staging 环境全部关键制品、基础设施模板与最终数据库转储已完整备份至本地（仓库外部隔离目录）：
- **目录路径**：`D:\Project\hellopit-staging-backup-20261216\`
  - `release-v2.0.0-rc.1\`：全部 9 份构建发布制品及 `SHA256SUMS`（已完成 9/9 SHA-256 一致性校验）。
  - `infra-templates\`：`Caddyfile`（670 B）、`docker-compose.staging.yml`（2,595 B）、`hellopit-updater.service`（385 B）。
  - `db-snapshot\hellopit_staging_final.dump`（384,800 B `pg_dump -Fc` 全量快照）。
