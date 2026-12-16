# HelloPit Design System 2.0 架构与前端开发规范

## 1. 设计目标与视觉定位

HelloPit Design System 2.0 面向「严谨技术讨论 + 轻量交易撮合」双重场景，在保留 V2EX 式高信息密度与阅读克制感的同时，引入现代商业化 SaaS 产品的空间层次、清晰排版与一致交互反馈：

- **双主题同等品质**：亮色主题采用柔和纸感层次（`#F5F6F8` 画布 / `#FCFCFD` 内容面 / `#FFFFFF` 浮层），暗色主题采用柔和石墨深蓝层次（`#0E1117` 画布 / `#151A23` 内容面 / `#1D2432` 浮层），配合 **Cobalt-Indigo 品牌主强调色**（亮色 `#3B5BDB` / 暗色 `#748FFC`），避免刺眼纯白与纯黑。
- **克制、无模板化**：主列表、帖子楼层与管理队列以细分割线和紧凑间距组织，频道导航采用下划线焦点指示，禁止卡片嵌套、过度圆角、渐变装饰或侧边粗装饰条。
- **纯正简体中文体验**：面向 V2 首发阶段，全站用户与管理员界面统一采用纯正简体中文，内部领域术语、枚举值与角色代码均通过 `src/shared/copy/labels.ts` 映射为中文展示，不破坏后端多语言词典契约。

---

## 2. 唯一设计变量体系（Design Tokens）

设计变量定义于 `src/app/globals.css`（`:root` 与 `.dark`）及结构化字典 `src/design-system/tokens.ts`：

### 2.1 色彩变量

| 语义分类 | CSS 变量 | 亮色（Light） | 深色（Graphite-Cobalt Dark） | 用途 |
| :--- | :--- | :--- | :--- | :--- |
| Background | `--hp-bg` | `#F5F6F8` | `#0E1117` | 整站页面底层画布 |
| Surface | `--hp-surface` | `#FCFCFD` | `#151A23` | 主内容区、卡片与侧栏表面 |
| Surface Secondary | `--hp-surface-secondary` | `#ECEFF4` | `#1E2533` | 次级区域、徽章底色、代码块顶栏 |
| Elevated Surface | `--hp-surface-elevated` | `#FFFFFF` | `#1D2432` | 弹窗、下拉菜单、抽屉与气泡浮层 |
| Sunken Surface | `--hp-surface-sunken` | `#ECEFF4` | `#1E2533` | 表单内置块、空状态底色与代码底色 |
| Primary Text | `--hp-text-primary` | `#131A26` | `#E8ECF4` | 标题、正文与关键内容 |
| Secondary Text | `--hp-text-secondary` | `#435066` | `#B6C0D1` | 副文本、按钮次要文字与导航项 |
| Muted Text | `--hp-text-muted` | `#5D6B82` | `#93A1B7` | 时间、楼层、占位符与辅助提示 |
| Border / Divider | `--hp-border` / `--hp-divider` | `#D9E0EC` / `#E7EBF2` | `#273142` / `#202838` | 外框描边与列表行内分割线 |
| Primary / Accent | `--hp-primary` / `--hp-accent` | `#162033` / `#3B5BDB` | `#E8ECF4` / `#748FFC` | 主操作按钮与 Cobalt-Indigo 焦点高亮 |
| 状态语义 | `--hp-{success,warning,error,info,trade}-{bg,fg,border}` | 专属低饱和底色与高对比前景 | 暗色专属透明混色底与高可读文字 | 审批态、交易态、表单校验与警示条 |

> 注意：`--hp-surface-sunken`、`--hp-surface-muted`、`--hp-text-subtle`、`--hp-text-disabled`、`--hp-border-soft` 等别名必须在 `:root` 与 `.dark` 中分别显式声明，避免 CSS 自定义属性按静态继承解析导致暗色模式失效。

### 2.2 排版字阶与尺寸阶梯

- **字体栈**：优先调用跨平台清晰无衬线字体（`PingFang SC`、`Hiragino Sans GB`、`Microsoft YaHei`、`Segoe UI`、`Roboto`）；代码与等宽数字采用 `JetBrains Mono` / `SFMono-Regular` 并统一应用 `tabular-nums`。
- **控件高度**：`xs` (`28px`)、`sm` (`32px`)、`md` (`36px`)、`lg` (`40px`)，粘性顶栏 `52px`。
- **容器宽度**：社区主容器 `76rem (1216px)`、管理后台 `85rem (1360px)`、认证卡片 `28rem (448px)`。
- **圆角与层级**：`sm` (`4px`)、`md` (`6px`)、`lg` (`8px`)、`xl` (`12px`)；`z-index` 分层为粘性顶栏 `30`、下拉菜单 `40`、抽屉 `45`、模态框 `50`、Toast `60`。

### 2.3 动效与无障碍准则

- 过渡时长控制在 `100ms–240ms`，采用 `cubic-bezier(0.23, 1, 0.32, 1)` 阻尼感缓动曲线，仅对低频浮层/对话框施加状态过渡，高频讨论列表保持干脆响应，并遵守 `@media (prefers-reduced-motion: reduce)` 自动降级。
- 交互元素统一具备 `focus-visible` 蓝环高亮（`--hp-focus`），不移除键盘焦点指示；禁用态保持可识别对比度。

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
4. **零中英文混杂界面规范**：
   - 面向用户与管理员的前端页面、弹窗、表单占位符、下拉选项与提示信息一律使用纯正简体中文，禁止直接暴露 `Tab`、`Node`、`Topic`、`Credit`、`TL0–TL7`、`Owner`、`PublicID`、`Slug`、`under_review` 等内部代码/枚举词；允许保留必要品牌、协议与技术专有名词（`HelloPit`、`GitHub`、`Markdown`、`HTTPS`、`SMTP`、`SHA-256`、`Ed25519`、`UTC`、`ISO 3166-1`、`PNG/JPEG/WebP`）。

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
