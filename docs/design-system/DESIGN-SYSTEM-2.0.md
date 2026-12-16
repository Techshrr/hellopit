# HelloPit Design System 2.0 架构与前端开发规范

## 1. 设计目标与视觉定位

HelloPit Design System 2.0 面向「严谨技术讨论 + 轻量交易撮合」双重场景，在保留 V2EX 式高信息密度与阅读克制感的同时，引入现代商业化 SaaS 产品的空间层次、清晰排版与一致交互反馈：

- **双主题同等品质**：亮色主题采用柔和纸感层次（`#F3F5F8` 画布 / `#FAFBFD` 内容面 / `#FFFFFF` 浮层），暗色主题采用柔和石墨色系（`#11151C` 画布 / `#191F29` 内容面 / `#283140` 浮层），避免刺眼纯白与纯黑。
- **克制、无模板化**：主列表、帖子楼层与管理队列以细分割线和紧凑间距组织，禁止卡片嵌套、过度圆角、渐变装饰或侧边粗装饰条。
- **简体中文一致体验**：面向 V2 首发阶段，全站用户可见界面统一采用简体中文，移除界面语言切换开关，不破坏后端多语言词典契约。

---

## 2. 唯一设计变量体系（Design Tokens）

设计变量定义于 `src/app/globals.css`（`:root` 与 `.dark`）及结构化字典 `src/design-system/tokens.ts`：

### 2.1 色彩变量

| 语义分类 | CSS 变量 | 亮色（Light） | 深色（Graphite Dark） | 用途 |
| :--- | :--- | :--- | :--- | :--- |
| Background | `--hp-bg` | `#F3F5F8` | `#11151C` | 整站页面底层画布 |
| Surface | `--hp-surface` | `#FAFBFD` | `#191F29` | 主内容区、卡片与侧栏表面 |
| Surface Secondary | `--hp-surface-secondary` | `#E9EDF3` | `#232B38` | 次级区域、徽章底色、代码块顶栏 |
| Elevated Surface | `--hp-surface-elevated` | `#FFFFFF` | `#283140` | 弹窗、下拉菜单、抽屉与气泡浮层 |
| Sunken Surface | `--hp-surface-sunken` | `#EDF1F5` | `#151A23` | 表单内置块、空状态底色与代码底色 |
| Primary Text | `--hp-text-primary` | `#1F2733` | `#E7EBF1` | 标题、正文与关键内容 |
| Secondary Text | `--hp-text-secondary` | `#475467` | `#B8C1CE` | 副文本、按钮次要文字与导航项 |
| Muted Text | `--hp-text-muted` | `#637083` | `#96A3B6` | 时间、楼层、占位符与辅助提示 |
| Border / Divider | `--hp-border` / `--hp-divider` | `#D8DFE9` / `#E4E9F0` | `#303B4B` / `#273141` | 外框描边与列表行内分割线 |
| Primary / Accent | `--hp-primary` / `--hp-accent` | `#1E293B` / `#2563EB` | `#E7EBF1` / `#60A5FA` | 主操作按钮与焦点/链接高亮 |
| 状态语义 | `--hp-{success,warning,error,info,trade}-{bg,fg,border}` | 专属低饱和底色与高对比前景 | 暗色专属透明混色底与高可读文字 | 审批态、交易态、表单校验与警示条 |

> 注意：`--hp-surface-sunken`、`--hp-surface-muted`、`--hp-text-subtle`、`--hp-text-disabled`、`--hp-border-soft` 等别名必须在 `:root` 与 `.dark` 中分别显式声明，避免 CSS 自定义属性按静态继承解析导致暗色模式失效。

### 2.2 排版字阶与尺寸阶梯

- **字体栈**：优先调用跨平台清晰无衬线字体（`PingFang SC`、`Hiragino Sans GB`、`Microsoft YaHei`、`Segoe UI`、`Roboto`）；代码与等宽数字采用 `JetBrains Mono` / `SFMono-Regular` 并统一应用 `tabular-nums`。
- **控件高度**：`xs` (`28px`)、`sm` (`32px`)、`md` (`36px`)、`lg` (`40px`)，粘性顶栏 `52px`。
- **容器宽度**：社区主容器 `76rem (1216px)`、管理后台 `85rem (1360px)`、认证卡片 `28rem (448px)`。
- **圆角与层级**：`sm` (`4px`)、`md` (`6px`)、`lg` (`8px`)、`xl` (`12px`)；`z-index` 分层为粘性顶栏 `30`、下拉菜单 `40`、抽屉 `45`、模态框 `50`、Toast `60`。

### 2.3 动效与无障碍准则

- 过渡时长控制在 `100ms–240ms`，严格使用 `cubic-bezier(0.22, 1, 0.36, 1)` 等克制缓动曲线，并遵守 `@media (prefers-reduced-motion: reduce)` 自动降级。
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
