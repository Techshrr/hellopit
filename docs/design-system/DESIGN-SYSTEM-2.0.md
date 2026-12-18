# HelloPit Design System 2.0 架构与前端开发规范

## 1. 设计目标与视觉定位

HelloPit Design System 2.0 面向「严谨技术讨论 + 轻量交易协作」双重场景，彻底摆脱早期参考站依赖与模板化视觉复用，确立 HelloPit 专属的 **「纯净中性灰白 × 极简炭黑 + 克制交互蓝」** 品牌视觉识别体系，并按页面核心任务独立构建 6 套布局壳层：

- **纯净中性灰白 × 极简炭黑 + 克制交互蓝**：亮色主题采用高通透中性纸白画布（`#f8f9fa` 画布 / `#ffffff` 内容面 / `#f1f3f5` 次级块），暗色主题采用柔和深炭灰阶（`#0b0d10` 画布 / `#13161b` 内容面 / `#1b2028` 浮层），以 **极简炭黑（`#111827` / 暗色 `#f3f4f6`）承载主行动按钮与品牌重心**，配合 **克制交互蓝（`#2563eb` / 暗色 `#60a5fa`）表达焦点态、链接、选中指示与关键徽标**，在高信息密度与长时间阅读舒适度之间取得稳定平衡。
- **6 套独立页面布局壳层与用户空间三分界**：禁止全站机械套用社区首页双栏与右侧栏；独立拆分 **社区发现与信息流（`CommunityShell`）**、**帖子阅读（`ReadingShell`）**、**公开个人/商家空间（`ProfileShell`）**、**个人工作台（`WorkspaceShell`）**、**法律与帮助文档（`DocsShell`）** 及 **后台治理（`AdminShell`）**；用户空间明确区分为公开个人主页 `/u/[username]`、个人中心 `/center` 与 8 子页账号设置 `/settings/*`。
- **克制、无模板化、专注阅读**：主列表、帖子楼层与管理队列以细分割线和清晰留白组织，严格消除卡片嵌套与多余边框；帮助中心（`/help`）、关于页（`/about`）与法律政策中心（`/legal/*`）采用顶部页眉与正文等宽对齐的无干扰阅读模式。
- **纯正现代简体中文体验**：严格遵守 [PRODUCT-LANGUAGE-GUIDELINES.md](./PRODUCT-LANGUAGE-GUIDELINES.md)（V3.0），统一使用「分类 → 版块 → 帖子 → 回复」结构词汇，不向用户或后台暴露内部状态机、HTTP 状态码与原始 JSON。

---

## 2. 唯一设计变量体系（Design Tokens）

设计变量定义于 `src/app/globals.css`（`:root` 与 `.dark`）及结构化字典 `src/design-system/tokens.ts`：

### 2.1 色彩变量

| 语义分类 | CSS 变量 | 亮色（Neutral Light） | 深色（Neutral Dark） | 用途 |
| :--- | :--- | :--- | :--- | :--- |
| Background | `--hp-bg` | `#f8f9fa` | `#0b0d10` | 整站页面底层中性灰白/深炭画布 |
| Surface | `--hp-surface` | `#ffffff` | `#13161b` | 主内容区、卡片与阅读区域表面 |
| Surface Secondary | `--hp-surface-secondary` | `#f1f3f5` | `#1b2028` | 次级区域、徽章底色、代码块顶栏 |
| Elevated Surface | `--hp-surface-elevated` | `#ffffff` | `#1a1f27` | 弹窗、下拉菜单、抽屉与气泡浮层 |
| Sunken Surface | `--hp-surface-sunken` | `#f3f4f6` | `#171b22` | 表单内置块、空状态底色与代码底色 |
| Primary Text | `--hp-text-primary` | `#111827` | `#f3f4f6` | 标题、正文与关键内容（> 14:1） |
| Secondary Text | `--hp-text-secondary` | `#4b5563` | `#d1d5db` | 副文本、按钮次要文字与导航项（> 7:1） |
| Muted Text | `--hp-text-muted` | `#596270` | `#8b94a3` | 时间、楼层、占位符与辅助提示（> 5.5:1） |
| Border / Divider | `--hp-border` / `--hp-divider` | `#e5e7eb` / `#f0f2f5` | `#252b36` / `#1e232c` | 外框描边与列表行内分割线 |
| Primary / Accent | `--hp-primary` / `--hp-accent` | `#111827` / `#2563eb` | `#f3f4f6` / `#60a5fa` | 主操作按钮与克制交互蓝焦点高亮 |
| 状态语义与警示 | `--hp-{success,warning,error,info,trade,badge-danger}-*` | 高对比语义色（`Warning` `#9a4109`、`Badge Danger` `#dc2626`） | 暗色高可读配比（`Warning` `#fcd34d` 等） | 审批态、交易态、未读角标与表单校验 |

> 注意：`--hp-surface-sunken`、`--hp-surface-muted`、`--hp-text-subtle`、`--hp-text-disabled`、`--hp-border-soft` 等别名必须在 `:root` 与 `.dark` 中分别显式声明，避免 CSS 自定义属性按静态继承解析导致暗色模式失效。

### 2.2 排版字阶与尺寸阶梯

- **字体栈**：优先调用跨平台清晰无衬线字体（`PingFang SC`、`Hiragino Sans GB`、`Microsoft YaHei`、`Segoe UI`、`Roboto`）；代码与等宽数字采用 `JetBrains Mono` / `SFMono-Regular` 并统一应用 `tabular-nums`。
- **控件高度**：`xs` (`28px`)、`sm` (`32px`)、`md` (`36px`)、`lg` (`40px`)，粘性顶栏 `52px`。
- **容器宽度**：社区主容器 `76rem (1216px)`、管理后台 `85rem (1360px)`、认证卡片 `28rem (448px)`。
- **圆角与层级**：`sm` (`4px`)、`md` (`6px`)、`lg` (`8px`)、`xl` (`12px`)；`z-index` 分层为粘性顶栏 `30`、下拉菜单 `40`、抽屉 `45`、模态框 `50`、Toast `60`。

### 2.3 动效与无障碍准则

- **触控与标题层级铁律**：移动端导航抽屉按钮、搜索、通知铃铛、主题切换及复选框触控区须保证不低于 `40px–44px` 可点热区；任意列表页 `<h1>` 主标题字号必须严格高于列表子项 `<h2>`，界面禁止 `10px` 正文或微缩徽标。
- **实时动效克制原则**：使用原生 `@keyframes hp-fade-slide-in` 配合 `cubic-bezier(0.23, 1, 0.32, 1)`，避免使用无效 `animate-in` 或通用 `transition-all`；禁止使用 `router.refresh()` 导致输入草稿丢失。
- **骨架屏（Skeleton）与加载体验规范**：
  - **同尺寸原则**：骨架块的行高、间距与卡片高度必须与真实内容保持一致，降低慢网络下的累计布局偏移（CLS）；
  - **使用边界**：布局可预期的列表、卡片、详情与表格统一使用 Skeleton；`Spinner` 仅用于提交按钮内或无法预测尺寸的瞬时操作反馈；
  - **统一目录与零新依赖**：复用骨架组件集中存放于 `src/components/skeleton/`（如 `SkeletonLine`、`SkeletonTopicCard`、`SkeletonTopicList`、`SkeletonReplyRow`、`SkeletonTableRow`），基于 Tailwind `animate-pulse` 与既有 `@/components/ui` `Skeleton` 实现，禁止各页面散写或引入第三方骨架库；
  - **页面内局部 `<Suspense>` 流式边界（HTTP 状态码与 DOM 唯一性红线）**：在 Next.js 16 App Router 中，路由级 `loading.tsx` 会提前 flush HTTP `200`（破坏 `notFound()` 的 `404` 及 `redirect()`/`permanentRedirect()` 的 `307`/`308` 语义），并在流式阶段生成隐藏副本槽位。因此 HelloPit 统一采用「`src/components/skeleton/` 复用组件库 + 服务端存在性/鉴权守卫完成后在页面内局部 `<Suspense>` 挂载骨架」方案（已接入 `/`、`/n/[slug]`、`/t/[publicId]`、`/merchants/[slug]`、`/u/[username]`；`/admin` 保持同步守卫与数据直出，`SkeletonAdminWorkbench` / `SkeletonTableRow` 供异步/客户端表格复用）；
  - **楼层号兼容性（ADR-0005）**：`SkeletonReplyRow` 仅占据视觉空间，严禁渲染伪造的真实楼层号（如 `#1`、`#2`），以免与软删除占位编号语义冲突。

---

## 3. 分层组件架构与目录索引

### 3.1 基础原语层（`src/components/ui/`，共 38 个模块）

基于 **Radix UI + Lucide React + CVA + Tailwind CSS v4 + Sonner + highlight.js** 构建，统一通过 `@/components/ui` 导出：

- **基础操作与展示**：`Button` / `IconButton`、`Badge` / `Tag`、`Avatar`、`Card`（4 变体）、`Alert`（5 变体）、`Separator`、`HelloPitLogoMark` / `GitHubBrandIcon`
- **表单与选择**：`FormField` / `FormLabel` / `FormDescription` / `FormError`、`Input`、`Textarea`、`Select` / `NativeSelect`、`Combobox`、`Checkbox`、`RadioGroup`、`Switch`、`DatePicker`
- **导航与信息组织**：`NavigationMenu`、`MobileNavigation`、`Breadcrumb`、`Sidebar` / `SidebarSection` / `SidebarNav`、`Tabs`、`Pagination`、`Table`、`List`
- **内容渲染**：`Blockquote`、`CodeBlock` / `InlineCode`、`MarkdownRenderer` / `RichTextContent`、`ImagePreview`、`FileAttachment`
- **交互浮层与反馈**：`Dialog`、`ConfirmDialog` / `PromptDialog`、`Sheet`、`DropdownMenu`、`Popover`、`Tooltip`、`Toaster` (`toast`)、`Skeleton` / `Spinner` / `Progress`、`EmptyState` / `ErrorState` / `LoadingState`

### 3.2 业务组合层（`src/components/business/`）

- `community.tsx`：`TrustLevelBadge`、`UserRoleBadge`、`UserIdentity`、`UserProfile`、`TopicItem`、`TopicHeader`、`ReplyItem`、`CommentThread`
- `merchant.tsx`：`MerchantVerificationBadge`、`MerchantStatusBadge`、`MerchantMemberRoleBadge`、`MerchantIdentity`、`MerchantProfileCard`、`MerchantDirectoryItem`
- `trade.tsx`：`TradeTypeBadge`、`TradeStatusBadge`、`TradeIntentStatusBadge`、`TradePartyIdentity`、`TradeTransactionCard`、`TransactionTimeline`、`ProgressUpdate`、`CompletionConfirmation`
- `admin.tsx`：`StatusIndicator`、`StatisticsPanel`、`FilterBar`、`SearchPanel`、`AdminDataTable`、`AuditLogViewer`

---

## 4. 工程边界与强制开发规范

1. **ESLint 分层边界（`eslint.config.mjs`）**：
   - `uiPrimitivesBoundaryRules` 严禁 `src/design-system/**` 与 `src/components/ui/**` 导入 `@/modules/*`、`@/shared/db/*` 或 `@/components/business/*`，保证基础组件纯粹领域无关。
2. **禁止项清单**：
   - 严禁使用浏览器原生 `window.alert`、`window.confirm`、`window.prompt`，必须使用 `ConfirmDialog`、`PromptDialog`、`Dialog` 或 `toast`。
   - 严禁在业务页面和业务组件中手绘非品牌 `<svg>` 图标，统一从 `lucide-react` 或 `@/components/ui` 品牌图标导入。
   - 严禁使用硬编码亮暗色彩类名（如 `bg-white`、`neutral-*`、`gray-*`），必须使用语义化 `--hp-*` Design Tokens。
   - 严禁混用或引入第二套 UI 组件库（禁止 AntD / MUI / Chakra UI 等），亦禁止在 `/design-system` 之外新增无关样式演示路由。
3. **受控 Showcase 门禁（`/design-system`）**：
   - 路由 `src/app/design-system/page.tsx` 在开发与测试环境下可访问；当 `NODE_ENV === "production"` 时，除非显式设置 `ENABLE_DESIGN_SYSTEM_SHOWCASE="true"`，否则自动调用 `notFound()` 返回 `404`。
4. **纯正简体中文产品语言规范（V3.0）**：
   - 面向用户与管理员的前端页面、弹窗、表单占位符、下拉选项、邮件模板与法律文档一律遵循 [PRODUCT-LANGUAGE-GUIDELINES.md](./PRODUCT-LANGUAGE-GUIDELINES.md) 使用自然、通俗、克制的简体中文，禁止直接暴露 `Tab`、`Node`、`Topic`、`InProgress`、`Completed`、`TL0–TL4`、`Owner`、`Editor`、`409`、`#50/#51` 等内部状态或工程标识；保留必要品牌与技术专有名词（`HelloPit`、`GitHub`、`Google`、`Cloudflare Turnstile`、`Markdown`、`HTTPS`、`SHA-256`、`Cookie`）。

---

## 5. 动态网站品牌资产系统与管理后台九分组架构

### 5.1 动态网站基础信息与品牌资产（`src/shared/branding/` + `SiteBrandMark`）

- 管理员可在后台「系统设置」在线编辑网站名称、副标题、简介、联系邮箱、页脚声明与 SEO 配置，并上传或恢复以下 5 类品牌资产，无需重新构建或重启进程：`logo_light`（浅色标志）、`logo_dark`（深色标志）、`favicon`（浏览器图标）、`email_logo`（系统邮件顶部标志）、`og_image`（网站分享封面图）。
- 服务端通过魔数校验 + `sharp` 真实解码，严格拦截 SVG / HTML / 脚本载荷与越界尺寸，剥离全部 EXIF/GPS 元数据并重编码为标准 PNG/JPEG，生成 12 位 SHA-256 内容哈希作为版本参数 `?v=<hash>`。
- 二进制分发路由 `/api/v1/branding/assets/[slot]` 输出 `ETag`、`304` 协商缓存、`X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'` 与强不可变缓存头；写入及恢复均写入 `moderation_logs` 并调用 `revalidatePath("/", "layout")` 即时刷新全站，同步刷新系统邮件页眉页脚品牌内容。

### 5.2 管理后台九分组信息架构（`AdminShell` + `/admin?section=*`）

为避免全部治理表单堆叠于单一超长页面，后台重构为 9 个独立可达分组：
1. **运营概览**（`/admin?section=overview`）：核心待办统计、待初始化警示、快捷分区导览与高敏密码重验证；
2. **会员管理**（`/admin?section=users`）：版主委任/撤销、信任等级手动覆盖/解除、注册准入与邀请码、永久封禁账号；
3. **社区治理**（`/admin?section=community`）：分类与版块编排、交易开关，以及多置顶帖子聚合管理（全站/版块设顶、权重、时效与取消）；
4. **商家管理**（`/admin?section=merchants`）：商家认证审核队列、经营状态切换与失联所有者紧急恢复；
5. **交易治理**（`/admin?section=trade`）：交易异常举报联动处置与违规评价隐藏；
6. **法律与合规**（`/admin?section=compliance`）：国家/地区准入开关（ISO 3166-1）、8 份法定文档不可变版本发布与隐私权利工单处置；
7. **系统设置**（`/admin?section=settings`）：网站基础信息与 SEO 设置、五类品牌资产图标管理、系统策略参数与中央邮箱域名白名单；
8. **安全审计**（`/admin?section=audit`）：全站不可篡改治理审计日志筛选与核验；
9. **在线升级**（`/admin/updates`）：独立特权升级通道配置、清单验签、制品校验与回滚记录。

> **关联规范**：[PRODUCT-LANGUAGE-GUIDELINES.md](./PRODUCT-LANGUAGE-GUIDELINES.md) · [TYPOGRAPHY-AND-FORMS.md](./TYPOGRAPHY-AND-FORMS.md) · [PINNED-CAROUSEL.md](./PINNED-CAROUSEL.md)
