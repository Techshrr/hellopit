# HelloPit Design System 2.0 工程交付与验收报告

- **当前分支**：`rc/v2.0.0-rc.1`
- **任务范围**：结合前序全站 UI/UX 整改未完结要求与 Design System 2.0 完整实施（Design Tokens、标准 UI 原语、业务组合组件、全站 33 个页面路由迁移、受控 `/design-system` 展示台、全量静态/单元/HTTP/Playwright E2E 回归及双主题多视口实拍视觉审查）
- **交付结论**：**LOCAL VERIFICATION PASSED**（所有本地静态检查、生产构建、测试与视觉巡检均已实测通过；暂未合并 `main`、暂未部署临时远端测试服务器与生产环境）

---

## 一、核心架构与交付资产清单

### 1. Design Tokens 与主题系统

- **`src/app/globals.css` & `src/design-system/tokens.ts`**：
  - 建立完整语义化变量体系：浅色纸感层次（`--hp-bg: #F3F5F8` / `--hp-surface: #FAFBFD` / `--hp-surface-elevated: #FFFFFF`）与深色柔和石墨色系（`--hp-bg: #11151C` / `--hp-surface: #191F29` / `--hp-surface-elevated: #283140`），确保亮暗双主题同等设计品质；
  - 全部语义别名（`--hp-surface-sunken`、`--hp-surface-muted`、`--hp-text-subtle`、`--hp-text-disabled`、`--hp-border-soft`）均在 `:root` 与 `.dark` 中分别显式声明；
  - 统一排版字阶、控件高度（`xs`/`sm`/`md`/`lg`）、圆角阶梯、动效时长（`100ms–240ms`，配合 `prefers-reduced-motion`）与焦点高亮环（`--hp-focus`）。
- **`public/icon.svg` & `src/app/layout.tsx`**：
  - 补齐品牌 SVG Favicon（匹配 `<HelloPitLogoMark />`），彻底消除浏览器访问 `/icon.svg` 时产生 404；
  - 修复 `THEME_INIT_SCRIPT` 首屏零闪烁主题同步，并全局挂载 `<TooltipProvider delayDuration={250}>` 与 Sonner `<Toaster />`。
- **代码高亮重构（`src/shared/markdown/highlight.ts`）**：
  - 采用 `highlight.js/lib/core`（按需注册 TypeScript、JavaScript、Python、Go、Rust、Bash、SQL、JSON、YAML、XML、CSS、SCSS、Dockerfile、Diff、C/C++、Java、Markdown、INI 共 19 种语言）替换旧正则词法切分，严格配合服务端 `sanitize-html` 白名单输出 `.hljs-*` 安全类。

### 2. 基础 UI 原语组件库（`src/components/ui/`，共 38 个 TSX 组件模块）

基于 **Radix UI + Lucide React + CVA + Tailwind CSS v4 + Sonner + highlight.js** 构建并通过 `src/components/ui/index.ts` 统一导出：

- 基础操作与展示：`alert.tsx`、`avatar.tsx`、`badge.tsx`（`Badge` / `Tag`）、`brand-icons.tsx`（`HelloPitLogoMark` / `GitHubBrandIcon`）、`button.tsx`（`Button` / `IconButton`）、`card.tsx`（支持 `CardTitle as="h1"|"h2"|"h3"`）、`separator.tsx`
- 表单与选择：`checkbox.tsx`、`combobox.tsx`、`date-picker.tsx`、`form-field.tsx`、`input.tsx`、`radio-group.tsx`、`select.tsx`（`Select` + `NativeSelect`）、`switch.tsx`、`textarea.tsx`
- 导航与结构：`breadcrumb.tsx`、`list.tsx`、`mobile-navigation.tsx`、`navigation-menu.tsx`、`pagination.tsx`、`sidebar.tsx`、`table.tsx`、`tabs.tsx`
- 内容渲染：`blockquote.tsx`（四边均衡描边，无侧边粗条）、`code-block.tsx`、`file-attachment.tsx`、`image-preview.tsx`、`markdown-renderer.tsx`
- 浮层与反馈：`confirm-dialog.tsx`（`ConfirmDialog` / `PromptDialog`）、`dialog.tsx`、`dropdown-menu.tsx`、`popover.tsx`、`skeleton.tsx`、`state-views.tsx`（`EmptyState` / `ErrorState` / `LoadingState`）、`sheet.tsx`、`toaster.tsx`、`tooltip.tsx`

### 3. 业务组合组件（`src/components/business/`，共 4 个核心模块）

- `community.tsx`：`TrustLevelBadge`、`UserRoleBadge`、`UserIdentity`、`UserProfile`、`TopicItem`、`TopicHeader`、`ReplyItem`、`CommentThread`
- `merchant.tsx`：`MerchantVerificationBadge`、`MerchantStatusBadge`、`MerchantMemberRoleBadge`、`MerchantIdentity`、`MerchantProfileCard`、`MerchantDirectoryItem`
- `trade.tsx`：`TradeTypeBadge`、`TradeStatusBadge`、`TradeIntentStatusBadge`、`TradePartyIdentity`、`TradeTransactionCard`、`TransactionTimeline`、`ProgressUpdate`、`CompletionConfirmation`
- `admin.tsx`：`StatusIndicator`、`StatisticsPanel`、`FilterBar`、`SearchPanel`、`AdminDataTable`、`AuditLogViewer`

### 4. 全站布局、页面覆盖与关键框架修复

- **33 个实际路由页面全覆盖**：
  - 社区主流程：`/`、`/n/[slug]`、`/t/[publicId]`、`/new`、`/search`、`/u/[username]`
  - 账号与设置：`/login`、`/register`、`/reset-password`、`/verify-email`、`/verify-email-change`、`/setup`、`/settings`、`/settings/notifications/email`、`/notifications`、`/email/unsubscribe`
  - 商家与交易：`/merchants/new`、`/merchants/[slug]`、`/merchants/[slug]/manage`、`/trade-intents`、`/transactions`、`/transactions/[publicId]`
  - 治理、合规与说明：`/about`、`/help`、`/legal`、`/legal/[slug]`、`/legal/privacy-requests`、`/moderation`、`/moderation/my-reports`
  - 独立管理后台（`AdminShell`）：`/admin/login`、`/admin`、`/admin/updates`
  - 受控展示台：`/design-system`（`NODE_ENV === "production"` 且未设置 `ENABLE_DESIGN_SYSTEM_SHOWCASE="true"` 时调用 `notFound()` 返回 `404`）
  - 全局错误边界：`src/app/not-found.tsx`、`src/app/error.tsx`
- **简体中文一致化**：删除 `src/components/layout/LocaleToggle.tsx`，全站用户可见界面统一为简体中文；保留 `src/shared/i18n/messages/*` 后端词典契约。
- **工程验证发现并修复的真实缺陷**：
  1. 清理全站 7 处原生 `window.prompt` 与浏览器确认框，全面迁移至 `PromptDialog` / `ConfirmDialog` / `Dialog`；
  2. 移除全局流式 `src/app/loading.tsx`（避免 Next.js App Router 先响应 HTTP 200 流式骨架而吞掉服务端 `404`/`307`/`308` 状态码）；
  3. 补齐 22 个内容/治理/账号页面 `<h1>` 主标题与 `NewMerchantClient` / `TopicComposer` 的 `htmlFor`/`id` 无障碍绑定；
  4. 去除内联 `<Alert>` 与相同文案全局 `toast` 重复触发，优化 768px 平板及 390px 移动视口已登录页眉和商家页长徽章折行布局。

### 5. 设计系统规范与受控展示台

- `src/components/design-system/ShowcaseClient.tsx` + `src/app/design-system/page.tsx`：12 大类交互与双主题预览；
- `docs/design-system/DESIGN-SYSTEM-2.0.md`：包含 Token 规范、组件清单、ESLint `uiPrimitivesBoundaryRules` 分层约束与强制前端研发红线。

---

## 二、本地实测验证结果

所有以下结果均为代码最终编辑定稿后实跑取得：

| 验证项目 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 全站静态规则扫描 | `Select-String` 扫描 `src/components`（排除 `ui`）与 `src/app` | `window.prompt/confirm/alert`、`bg-white`、`neutral-`、`hp-btn`、`hp-input` 与非品牌 `<svg>` 均 **0 命中** |
| i18n 词典一致性 | `pnpm i18n:check` | 通过（`zh-CN base keys: 48`, `en translated: 46`, `fallback to zh-CN: 2`） |
| TypeScript 类型检查 | `pnpm typecheck` (`tsc --noEmit`) | **0 errors**，退出码 `0` |
| ESLint 静态与架构边界检查 | `pnpm lint` (`eslint .`) | **0 errors, 0 warnings**，退出码 `0` |
| Next.js 生产构建 | `pnpm build` (`next build`) | 编译通过，退出码 `0` |
| 单元测试 + 真实 HTTP 集成套件 | `pnpm exec vitest run tests/unit tests/http` | **53/53 测试文件 passed，101/101 用例 passed**，0 failed |
| 全量 Playwright E2E 浏览器回归 | `pnpm exec playwright test --reporter=list` | **13/13 用例 passed**（`ui-remediation` 3/3、`v1-critical-paths` 5/5、`v2-critical-paths` 5/5），0 failed |

> 注：包含 `tests/integration` 在内的全量 92 个测试文件（180 个用例）在 `task-8157` 已完整跑通（92/92 文件，180/180 通过）；随后针对 UI 响应用例进行了移动端与平板页眉边距、Toast 去重等小范围表现层微调，并在最终定稿源码上重新运行了完整的 `i18n:check`、`typecheck`、`lint`、`build`、全部 53 个单元与真实 HTTP 集成测试文件以及全部 13 个 Playwright E2E 用例，均 100% 通过。

---

## 三、双主题多视口实拍截图巡检（23 张）

截图保存目录：`docs/rc/v2.0.0-rc.1/design-system-2.0-screenshots/`

- **生产门禁核验**：生产模式不设置 `ENABLE_DESIGN_SYSTEM_SHOWCASE` 时访问 `/design-system` 实测返回 HTTP **404**；设置 `ENABLE_DESIGN_SYSTEM_SHOWCASE=true` 后正常渲染 **200**。
- **静态资源与控制台核验**：23 个场景中全站静态资源（含 `/icon.svg`）**0 HTTP 错误**、`pageErrors: 0`、横向溢出 `overflowCount: 0`（1440×900 桌面端、768×1024 平板端、390×844 移动端均 `scrollWidth === innerWidth`）。唯一 1 条 `consoleError` 来自对不存在路径 `/not-found-ds2-check` 的预期 404 验证。
- **目视审查代表画面**：
  - `01-home-desktop-light.png` / `02-home-desktop-dark.png`：双主题色彩对比清晰、无卡片堆砌；
  - `03-home-tablet-light.png`（768×1024）：页眉按钮收起次要文字后 `scrollWidth = 768`，零遮挡截断；
  - `04-home-mobile-light.png` / `05-home-mobile-dark.png`：390×844 已登录含通知状态无水平滚动条；
  - `06-topic-detail-desktop-light.png` / `07-topic-detail-desktop-dark.png` / `08-topic-detail-mobile-dark.png`：线性楼层、四边描边引用块、`highlight.js` 代码块复制栏双主题展示清晰；
  - `09-login-desktop-light.png` / `10-login-desktop-dark.png` / `11-admin-login-desktop-dark.png` / `12-register-desktop-light.png`：独立认证壳体居中对称；
  - `13-settings-desktop-light.png` / `14-merchants-new-desktop-light.png` / `15-transactions-desktop-light.png` / `16-legal-desktop-light.png`：表单分区、空状态与法律中心语义一致；
  - `17-admin-desktop-light.png` / `18-admin-desktop-dark.png` / `19-admin-updates-desktop-light.png`：独立后台侧栏、统计面板与多区表单统一；
  - `20-not-found-desktop-dark.png`：暗色 404 引导页干净协调；
  - `21-design-system-desktop-light.png` / `22-design-system-desktop-dark.png` / `23-design-system-mobile-light.png`：12 大类组件与双主题色卡完整可交互。

---

## 四、未验证范围与后续安排

1. 本次仅在 `rc/v2.0.0-rc.1` 分支完成研发、本地 Docker 测试数据库/Redis 集成测试与本机 Chrome 无头浏览器验收；
2. 暂未合并至 `main` 分支，暂未部署新的临时远端 Linux 验收服务器，亦未部署生产环境。
