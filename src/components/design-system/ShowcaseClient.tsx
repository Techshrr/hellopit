"use client";

import * as React from "react";
import {
  Bell,
  BookOpen,
  CheckCircle2,
  Compass,
  FolderKanban,
  Layers,
  MessageSquare,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Tag as TagIcon,
  Terminal,
  Trash2,
} from "lucide-react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import {
  AdminDataTable,
  AuditLogViewer,
  CompletionConfirmation,
  FilterBar,
  MerchantDirectoryItem,
  MerchantIdentity,
  MerchantMemberRoleBadge,
  MerchantProfileCard,
  MerchantStatusBadge,
  MerchantVerificationBadge,
  ProgressUpdate,
  SearchPanel,
  StatisticsPanel,
  StatusIndicator,
  TopicHeader,
  TopicItem,
  CommentThread,
  ReplyItem,
  TradeIntentStatusBadge,
  TradePartyIdentity,
  TradeStatusBadge,
  TradeTransactionCard,
  TradeTypeBadge,
  TransactionTimeline,
  TrustLevelBadge,
  UserIdentity,
  UserProfile,
  UserRoleBadge,
} from "@/components/business";
import {
  Alert,
  Avatar,
  Badge,
  Blockquote,
  Breadcrumb,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  CodeBlock,
  Combobox,
  ConfirmDialog,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  FileAttachment,
  FormField,
  GitHubBrandIcon,
  HelloPitLogoMark,
  IconButton,
  ImagePreview,
  InlineCode,
  Input,
  List,
  ListItem,
  LoadingState,
  MarkdownRenderer,
  MobileNavigation,
  NavigationMenu,
  NativeSelect,
  Pagination,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress,
  PromptDialog,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SidebarNav,
  SidebarSection,
  Skeleton,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tag,
  Textarea,
  Tooltip,
  toast,
} from "@/components/ui";
import {
  BREAKPOINTS,
  COLOR_TOKENS,
  MOTION_TOKENS,
  SPACING_AND_SIZE_TOKENS,
  TYPOGRAPHY_TOKENS,
} from "@/design-system";
import type { PublicReplyItem, TopicListItem } from "@/modules/discussion";
import type {
  TradeCompletionClaimView,
  TradeProgressUpdateView,
  TradeTransactionEventView,
  TradeTransactionSummaryView,
} from "@/modules/marketplace";
import type { PublicMerchantProfileView } from "@/modules/merchant";
import type { PublicModerationLogItem } from "@/modules/moderation";

const SAMPLE_TOPIC: TopicListItem = {
  publicId: "t_ds2demo001",
  title: "HelloPit Design System 2.0：双主题语义变量与无边框高密度列表实践",
  topicType: "trade",
  authorPartyType: "merchant",
  merchant: {
    publicId: "m_ds2demo01",
    slug: "cloud-lab-hk",
    displayName: "CloudLab HK",
    merchantType: "business",
    operatingStatus: "verified",
    badgeScope: "香港企业主体",
  },
  status: "active",
  replyCount: 24,
  upvoteCount: 41,
  isLocked: false,
  isPinned: true,
  pinScope: "global",
  pinPriority: 10,
  pinExpiresAt: null,
  isSunk: false,
  lastActiveAt: "2026-12-16T08:30:00.000Z",
  createdAt: "2026-12-16T02:15:00.000Z",
  node: {
    slug: "trade",
    name: "交易市场",
    tabSlug: "market",
    tabName: "交易",
    isTradeEnabled: true,
  },
  author: {
    accountId: 101,
    publicId: "u_ds2alice",
    username: "alice_dev",
    displayName: "Alice",
    trustLevel: 4,
    deleted: false,
    banned: false,
  },
  trade: {
    tradeKind: "service",
    tradeStatus: "Active",
    priceAmount: "299.00",
    currency: "CNY",
    isNegotiable: true,
  },
};

const SAMPLE_REPLY: PublicReplyItem = {
  publicId: "r_ds2demo01",
  floor: 1,
  status: "active",
  upvoteCount: 7,
  bodyMarkdown: "已确认 Light 纸感色调与 Graphite Dark 暗色背景对比度均满足 WCAG AA。",
  bodyHtml:
    '<p>已确认 Light 纸感色调与 Graphite Dark 暗色背景对比度均满足 <code>WCAG AA</code>，且楼层引用保持线性稳定。</p>',
  editedAt: null,
  withdrawnAt: null,
  createdAt: "2026-12-16T06:40:00.000Z",
  author: {
    accountId: 102,
    publicId: "u_ds2bob",
    username: "bob_ops",
    displayName: "Bob",
    trustLevel: 2,
    deleted: false,
    banned: false,
  },
  appends: [],
};

const SAMPLE_MERCHANT: PublicMerchantProfileView = {
  publicId: "m_ds2demo01",
  slug: "cloud-lab-hk",
  displayName: "CloudLab HK",
  merchantType: "business",
  operatingStatus: "verified",
  badgeScope: "企业主体认证",
  bio: "专注于边缘计算网络节点与轻量监控工具的独立基础设施团队。",
  verificationCountryCode: "HK",
  registrationCountryCode: "HK",
  operatingCountryCode: "SG",
  publicWebsiteUrl: "https://hellopit.com",
  publicSupportUrl: null,
  publicContactInfo: "support@example.com",
  showPublicContactInfo: false,
  verificationFactBadgeLabel: "Verified Business Merchant（企业主体核验通过）",
  disclaimerText:
    "主体核验徽章仅证明平台曾审核对应申报材料，绝不代表 HelloPit 对商品、服务、付款或实际履约提供担保。",
  verifiedAt: "2026-12-01T10:00:00.000Z",
  expiresAt: "2027-12-01T10:00:00.000Z",
  createdAt: "2026-11-28T09:00:00.000Z",
};

const SAMPLE_TX: TradeTransactionSummaryView = {
  publicId: "tx_ds20001",
  topicPublicId: SAMPLE_TOPIC.publicId,
  topicTitle: SAMPLE_TOPIC.title,
  tradeKind: "service",
  status: "CompletionPending",
  buyer: {
    partyType: "member",
    partyId: 201,
    publicId: "u_ds2bob",
    displayName: "bob_ops",
    slug: "bob_ops",
  },
  seller: {
    partyType: "merchant",
    partyId: 301,
    publicId: "m_ds2demo01",
    displayName: "CloudLab HK",
    slug: "cloud-lab-hk",
  },
  viewerRole: "buyer",
  priceAmountSnapshot: "299.00",
  currencySnapshot: "CNY",
  isNegotiableSnapshot: true,
  lastMeaningfulActivityAt: "2026-12-16T08:10:00.000Z",
  completedAt: null,
  cancelledAt: null,
  cancelledByRoleLabel: null,
  cancelReason: "",
  expiredAt: null,
  createdAt: "2026-12-15T12:00:00.000Z",
};

const SAMPLE_TX_EVENTS: TradeTransactionEventView[] = [
  {
    id: 1,
    fromStatus: null,
    toStatus: "InProgress",
    eventType: "transaction_created",
    actorPartyType: "merchant",
    actorPartyId: 301,
    actorUsername: "alice_dev",
    reason: "卖方接受交易意向并建立轻量交易记录",
    createdAt: "2026-12-15T12:00:00.000Z",
  },
  {
    id: 2,
    fromStatus: "InProgress",
    toStatus: "CompletionPending",
    eventType: "completion_claimed",
    actorPartyType: "merchant",
    actorPartyId: 301,
    actorUsername: "alice_dev",
    reason: "已按约定交付配置参数，等待买方确认完成",
    createdAt: "2026-12-16T08:10:00.000Z",
  },
];

const SAMPLE_PROGRESS: TradeProgressUpdateView = {
  publicId: "pu_ds2001",
  authorParty: SAMPLE_TX.seller,
  authorUsername: "alice_dev",
  body: "已完成测试环境部署与健康检查，等待买方验收后确认完成。",
  selfReportedDisclaimer: "参与方自述进度备注，未经 HelloPit 平台核验，不代表付款或履约证明。",
  createdAt: "2026-12-16T08:00:00.000Z",
};

const SAMPLE_CLAIM: TradeCompletionClaimView = {
  publicId: "cl_ds2001",
  claimantParty: SAMPLE_TX.seller,
  claimantActorPublicId: "u_ds2alice",
  claimantActorUsername: "alice_dev",
  note: "服务配置已交付，请查收",
  status: "Pending",
  expiresAt: "2026-12-19T08:10:00.000Z",
  respondedAt: null,
  responderParty: null,
  responderActorUsername: null,
  responseReason: "",
  createdAt: "2026-12-16T08:10:00.000Z",
};

const SAMPLE_AUDIT_LOGS: PublicModerationLogItem[] = [
  {
    publicId: "log_ds2001",
    actorRole: "admin",
    actorUsername: "sysadmin",
    actorDisplayName: "系统管理员",
    action: "email_allowlist.add",
    targetType: "email_domain",
    targetPublicId: "example.com",
    nodeId: null,
    beforeState: "absent",
    afterState: "enabled",
    reason: "上线前配置受信任企业邮箱域名",
    createdAt: "2026-12-16T07:30:00.000Z",
  },
];

const SAMPLE_HTML = `
  <p>HelloPit 全站富文本经 <strong>marked</strong> 与 <code>sanitize-html</code> 双层净化，严格保持 <a href="/legal/terms-of-service">站内链接</a> 与安全外链策略。</p>
  <blockquote><p>引用块采用四边均衡描边与柔和下沉表面，避免装饰性左侧粗边条。</p></blockquote>
`;

const SAMPLE_TS_CODE = `export async function verifyNodeAccess(slug: string): Promise<boolean> {
  if (!slug.trim()) return false;
  return slug !== "internal-only";
}`;

const CATEGORIES = [
  { id: "tokens", label: "设计变量与双主题" },
  { id: "buttons", label: "按钮与动作体系" },
  { id: "badges", label: "图标、品牌与徽章" },
  { id: "forms", label: "表单与选择器" },
  { id: "navigation", label: "导航与分页原语" },
  { id: "overlays", label: "弹窗、浮层与反馈" },
  { id: "content", label: "内容展示与代码块" },
  { id: "community", label: "社区业务组件" },
  { id: "merchant", label: "商家业务组件" },
  { id: "trade", label: "轻量交易组件" },
  { id: "admin", label: "管理治理组件" },
  { id: "states", label: "加载与异常状态" },
] as const;

export function ShowcaseClient() {
  const [selectVal, setSelectVal] = React.useState("tech");
  const [nativeSelectVal, setNativeSelectVal] = React.useState("cny");
  const [comboVal, setComboVal] = React.useState("share");
  const [checked, setChecked] = React.useState(true);
  const [switched, setSwitched] = React.useState(true);
  const [radioVal, setRadioVal] = React.useState("active");
  const [dateVal, setDateVal] = React.useState("2026-12-16");
  const [page, setPage] = React.useState(2);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [promptOpen, setPromptOpen] = React.useState(false);
  const [lastPromptValue, setLastPromptValue] = React.useState<string | null>(null);

  return (
    <div className="space-y-6">
      {/* 顶部控制台头部 */}
      <Card variant="elevated">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <HelloPitLogoMark size={24} />
              <h1 className="text-lg font-semibold tracking-tight text-[var(--hp-text-primary)]">
                HelloPit Design System 2.0 组件规范展示台
              </h1>
              <Badge variant="info">环境门禁受控预览</Badge>
            </div>
            <p className="text-xs leading-relaxed text-[var(--hp-text-muted)]">
              集中核验全部语义化 Design Tokens、38 个标准 UI 原语及社区 / 商家 / 交易 / 管理业务组合组件，支持实时切换浅色与深色模式。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button
              variant="outline"
              size="sm"
              onClick={() => toast.info("已确认：Design System 2.0 主题切换正常生效")}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              触发主题提示
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 快速锚点目录 */}
      <Card>
        <CardContent className="flex flex-wrap gap-1.5 p-3">
          {CATEGORIES.map((cat, idx) => (
            <a
              key={cat.id}
              href={`#ds-${cat.id}`}
              className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-2.5 py-1 text-xs font-medium text-[var(--hp-text-secondary)] transition-colors hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text-primary)] no-underline"
            >
              {idx + 1}. {cat.label}
            </a>
          ))}
        </CardContent>
      </Card>

      {/* 1. Design Tokens */}
      <section id="ds-tokens" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>1. 设计变量（Design Tokens）与双主题色板</CardTitle>
            <CardDescription>
              所有颜色均通过 `:root` 与 `.dark` CSS Custom Properties 声明，严禁在业务组件中写死色号。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {COLOR_TOKENS.map((tok) => (
                <div
                  key={tok.cssVar}
                  className="flex items-start gap-2.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/50 p-2.5"
                >
                  <span
                    className="mt-0.5 h-7 w-7 shrink-0 rounded-[var(--hp-radius-sm)] border border-[var(--hp-border-strong)]"
                    style={{ backgroundColor: `var(${tok.cssVar})` }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 text-[11px]">
                    <div className="font-semibold text-[var(--hp-text-primary)]">{tok.name}</div>
                    <div className="font-mono text-[var(--hp-text-muted)]">{tok.cssVar}</div>
                    <div className="mt-0.5 text-[var(--hp-text-subtle)]">
                      L {tok.light} / D {tok.dark}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <Separator />

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--hp-text-secondary)]">排版字阶（Typography Scale）</h3>
                <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                  {TYPOGRAPHY_TOKENS.scale.map((item) => (
                    <ListItem key={item.token} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--hp-text-primary)]">{item.role}</span>
                      <span className="font-mono text-[var(--hp-text-muted)]">
                        {item.size} · w{item.weight}
                      </span>
                    </ListItem>
                  ))}
                </List>
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--hp-text-secondary)]">
                  尺寸、圆角与动效（Spacing / Radius / Motion）
                </h3>
                <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                  <ListItem className="flex items-center justify-between text-xs">
                    <span>控件高度（xs / sm / md / lg）</span>
                    <span className="font-mono text-[var(--hp-text-muted)]">28 / 32 / 36 / 40px</span>
                  </ListItem>
                  <ListItem className="flex items-center justify-between text-xs">
                    <span>圆角阶梯（sm / md / lg / xl）</span>
                    <span className="font-mono text-[var(--hp-text-muted)]">
                      {SPACING_AND_SIZE_TOKENS.radius.sm} ~ {SPACING_AND_SIZE_TOKENS.radius.xl}
                    </span>
                  </ListItem>
                  <ListItem className="flex items-center justify-between text-xs">
                    <span>过渡时长（fast / normal / panel）</span>
                    <span className="font-mono text-[var(--hp-text-muted)]">
                      {MOTION_TOKENS.duration.fast} / {MOTION_TOKENS.duration.normal} / {MOTION_TOKENS.duration.panel}
                    </span>
                  </ListItem>
                  <ListItem className="flex items-center justify-between text-xs">
                    <span>基准验收视口</span>
                    <span className="font-mono text-[var(--hp-text-muted)]">
                      {BREAKPOINTS.mobile} · {BREAKPOINTS.md} · {BREAKPOINTS.desktop}
                    </span>
                  </ListItem>
                </List>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 2. 按钮体系 */}
      <section id="ds-buttons" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>2. 按钮与交互动作体系</CardTitle>
            <CardDescription>覆盖全部 6 种语义变体、4 种尺寸、加载态、禁用态与纯图标按钮。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary">主要操作 Primary</Button>
              <Button variant="secondary">次级操作 Secondary</Button>
              <Button variant="outline">描边按钮 Outline</Button>
              <Button variant="ghost">幽灵按钮 Ghost</Button>
              <Button variant="destructive">危险动作 Destructive</Button>
              <Button variant="link">文本链接 Link</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="xs">超小 xs</Button>
              <Button size="sm">紧凑 sm</Button>
              <Button size="md">标准 md</Button>
              <Button size="lg">强调 lg</Button>
              <Button loading>提交中 Loading</Button>
              <Button disabled>已禁用 Disabled</Button>
              <IconButton variant="outline" size="sm" aria-label="新建主题">
                <Plus className="h-4 w-4" />
              </IconButton>
              <IconButton variant="ghost" size="sm" aria-label="删除条目">
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 3. 图标、品牌标识、徽章与头像 */}
      <section id="ds-badges" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>3. 图标、品牌标识、徽章与头像</CardTitle>
            <CardDescription>全站唯一保留品牌矢量标识，其余业务图标均由 lucide-react 统一承载。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-2 text-xs font-medium">
                <HelloPitLogoMark size={28} /> HelloPit Logo
              </span>
              <span className="inline-flex items-center gap-2 text-xs font-medium">
                <GitHubBrandIcon size={20} /> GitHub OAuth
              </span>
              <span className="inline-flex items-center gap-2 text-xs text-[var(--hp-text-muted)]">
                <Compass className="h-4 w-4" />
                <MessageSquare className="h-4 w-4" />
                <Store className="h-4 w-4" />
                <ShieldCheck className="h-4 w-4" />
                <Bell className="h-4 w-4" />
                <Terminal className="h-4 w-4" />
                <Settings className="h-4 w-4" />
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral">默认 Neutral</Badge>
              <Badge variant="subtle">弱化 Subtle</Badge>
              <Badge variant="primary">主色 Primary</Badge>
              <Badge variant="accent">聚焦 Accent</Badge>
              <Badge variant="success">成功 Success</Badge>
              <Badge variant="warning">提醒 Warning</Badge>
              <Badge variant="trade">交易 Trade</Badge>
              <Badge variant="error">错误 Error</Badge>
              <Badge variant="danger">高危 Danger</Badge>
              <Badge variant="info">信息 Info</Badge>
              <Tag variant="outline">
                <TagIcon className="h-3 w-3" aria-hidden="true" />
                标签 Tag
              </Tag>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Avatar name="Alice" size="xs" />
              <Avatar name="Bob" size="sm" />
              <Avatar name="CloudLab" size="md" />
              <Avatar name="HelloPit" size="lg" />
              <Avatar name="SysAdmin" size="xl" />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 4. 表单与选择器 */}
      <section id="ds-forms" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>4. 表单控件与校验反馈</CardTitle>
            <CardDescription>统一标签、必填提示、焦点光环、禁用态及校验错误提示结构。</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <FormField label="主题标题" htmlFor="ds-input-title" required description="建议控制在 5–80 字以内">
              <Input
                id="ds-input-title"
                placeholder="输入清晰明确的技术问题或交易摘要..."
                leadingIcon={<Search className="h-3.5 w-3.5" aria-hidden="true" />}
              />
            </FormField>

            <FormField label="校验错误示例" htmlFor="ds-input-error" error="该字段不符合格式要求">
              <Input id="ds-input-error" error defaultValue="invalid@@domain" />
            </FormField>

            <FormField label="Radix 高级选择器（Select）">
              <Select value={selectVal} onValueChange={setSelectVal}>
                <SelectTrigger aria-label="选择社区板块">
                  <SelectValue placeholder="请选择分类" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tech">技术讨论</SelectItem>
                  <SelectItem value="share">经验分享</SelectItem>
                  <SelectItem value="trade">交易信息</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="原生兼容下拉框（NativeSelect）">
              <NativeSelect
                aria-label="选择结算展示币种"
                value={nativeSelectVal}
                onChange={(e) => setNativeSelectVal(e.target.value)}
              >
                <option value="cny">人民币 CNY</option>
                <option value="usd">美元 USD</option>
                <option value="hkd">港币 HKD</option>
              </NativeSelect>
            </FormField>

            <FormField label="可搜索组合选择器（Combobox）">
              <Combobox
                value={comboVal}
                onValueChange={setComboVal}
                options={[
                  { value: "share", label: "经验分享 (share)", description: "通用技术经验与实践总结" },
                  { value: "vps", label: "主机与网络 (vps)", description: "服务器评测与运维配置" },
                  { value: "trade", label: "轻量交易 (trade)", description: "需满足信任等级 3 级及以上或认证商家门槛" },
                ]}
              />
            </FormField>

            <FormField label="日期选择（DatePicker）" htmlFor="ds-date">
              <DatePicker id="ds-date" value={dateVal} onChange={(e) => setDateVal(e.target.value)} />
            </FormField>

            <div className="space-y-3 md:col-span-2">
              <FormField label="多行文本域（Textarea）" htmlFor="ds-textarea">
                <Textarea id="ds-textarea" rows={3} placeholder="支持 GFM Markdown 语法与代码块..." />
              </FormField>

              <div className="flex flex-wrap items-center gap-6 pt-1 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
                  <span>允许显示联系状态</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2">
                  <Switch checked={switched} onCheckedChange={setSwitched} />
                  <span>开启邮件通知提醒</span>
                </label>

                <RadioGroup
                  value={radioVal}
                  onValueChange={setRadioVal}
                  className="flex items-center gap-4"
                >
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <RadioGroupItem value="active" />
                    <span>进行中</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <RadioGroupItem value="closed" />
                    <span>已关闭</span>
                  </label>
                </RadioGroup>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 5. 导航与分页原语 */}
      <section id="ds-navigation" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>5. 导航、面包屑、标签页与分页器</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Breadcrumb
              items={[
                { label: "首页", href: "/" },
                { label: "技术讨论", href: "/?tab=tech" },
                { label: "Design System 2.0" },
              ]}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <NavigationMenu
                items={[
                  { key: "all", label: "全部", href: "#ds-navigation", active: true },
                  { key: "tech", label: "技术讨论", href: "#ds-navigation" },
                  { key: "market", label: "交易市场", href: "#ds-navigation", badge: <Badge variant="trade">3 级+</Badge> },
                ]}
              />
              <MobileNavigation
                title="移动端示例抽屉"
                links={[
                  { key: "home", label: "社区首页", href: "#ds-navigation", active: true },
                  { key: "help", label: "社区帮助", href: "/help" },
                ]}
              />
            </div>

            <Tabs defaultValue="underline">
              <TabsList>
                <TabsTrigger value="underline">下划线标签一</TabsTrigger>
                <TabsTrigger value="second">下划线标签二</TabsTrigger>
              </TabsList>
              <TabsContent value="underline">
                <p className="text-xs text-[var(--hp-text-secondary)]">
                  适合帖子列表、详情回复区与账号设置切换的高密度导航样式。
                </p>
              </TabsContent>
              <TabsContent value="second">
                <p className="text-xs text-[var(--hp-text-secondary)]">支持键盘左右方向键无缝切换。</p>
              </TabsContent>
            </Tabs>

            <div className="grid gap-4 md:grid-cols-2">
              <SidebarSection title="侧栏导航示例（SidebarNav）">
                <SidebarNav
                  items={[
                    { key: "overview", label: "账号概览", href: "#ds-navigation", active: true, icon: <BookOpen className="h-3.5 w-3.5" /> },
                    { key: "security", label: "安全与会话", href: "#ds-navigation", icon: <ShieldCheck className="h-3.5 w-3.5" />, badge: <Badge variant="success">正常</Badge> },
                  ]}
                />
              </SidebarSection>
              <div className="flex items-end">
                <Pagination page={page} totalPages={5} onPageChange={setPage} className="w-full" />
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 6. 交互浮层与反馈 */}
      <section id="ds-overlays" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>6. 弹窗、抽屉、浮层与 Toast 轻提示</CardTitle>
            <CardDescription>全站全面禁用浏览器原生 alert/confirm/prompt，统一通过 Radix Dialog 与 Sonner 承接。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm">打开标准弹窗</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>标准 Dialog 对话框</DialogTitle>
                    <DialogDescription>支持 Esc 关闭、焦点锁定与亮暗双主题适配。</DialogDescription>
                  </DialogHeader>
                  <p className="text-xs text-[var(--hp-text-secondary)]">正文内容遵循紧凑间距与清晰层级。</p>
                  <DialogFooter>
                    <Button size="sm">知道了</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Button variant="destructive" size="sm" onClick={() => setConfirmOpen(true)}>
                打开确认弹窗（ConfirmDialog）
              </Button>

              <Button variant="secondary" size="sm" onClick={() => setPromptOpen(true)}>
                打开输入弹窗（PromptDialog）
              </Button>

              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm">打开侧边抽屉（Sheet）</Button>
                </SheetTrigger>
                <SheetContent side="right">
                  <SheetHeader>
                    <SheetTitle>侧边详情抽屉</SheetTitle>
                  </SheetHeader>
                  <p className="mt-3 text-xs text-[var(--hp-text-secondary)]">
                    适用于移动导航抽屉、治理审计详情或辅助过滤器。
                  </p>
                </SheetContent>
              </Sheet>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">下拉菜单</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => toast.info("已复制永久链接")}>
                    复制永久链接
                  </DropdownMenuItem>
                  <DropdownMenuItem destructive onSelect={() => toast.warning("已触发举报演示")}>
                    举报该内容
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm">悬浮气泡 Popover</Button>
                </PopoverTrigger>
                <PopoverContent className="text-xs">
                  支持承载富文本说明、筛选快捷面板或引用预览信息。
                </PopoverContent>
              </Popover>

              <Tooltip content="键盘操作提示：支持 Focus 与 Hover 双触发">
                <Button variant="ghost" size="sm">悬停查看 Tooltip</Button>
              </Tooltip>
            </div>

            {lastPromptValue ? (
              <p className="text-xs text-[var(--hp-text-muted)]">
                最近一次 PromptDialog 输入结果：<span className="font-mono text-[var(--hp-text-primary)]">{lastPromptValue}</span>
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button size="xs" variant="outline" onClick={() => toast.success("操作成功：记录已保存")}>
                Toast 成功
              </Button>
              <Button size="xs" variant="outline" onClick={() => toast.info("系统通知：配置已刷新")}>
                Toast 信息
              </Button>
              <Button size="xs" variant="outline" onClick={() => toast.warning("请注意：该操作不可撤销")}>
                Toast 警告
              </Button>
              <Button size="xs" variant="outline" onClick={() => toast.error("提交失败：请检查输入内容")}>
                Toast 错误
              </Button>
            </div>

            <div className="grid gap-2 md:grid-cols-2">
              <Alert variant="info" title="信息提示 Info">标准公告或操作指引。</Alert>
              <Alert variant="success" title="操作成功 Success">变更已写入 PostgreSQL 并持久化。</Alert>
              <Alert variant="warning" title="风险注意 Warning">交易记录仅供双方记录，不提供资金担保。</Alert>
              <Alert variant="error" title="错误阻断 Error">权限校验未通过，请重新登录。</Alert>
            </div>

            <ConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              title="确认执行高敏演示操作？"
              description="此弹窗替代原生 window.confirm，确保交互语义与无障碍焦点一致。"
              destructive
              confirmText="确认执行"
              onConfirm={() => {
                setConfirmOpen(false);
                toast.success("已通过 ConfirmDialog 确认执行");
              }}
            />
            <PromptDialog
              open={promptOpen}
              onOpenChange={setPromptOpen}
              title="填写操作审计说明"
              label="变更理由"
              placeholder="例如：配合隐私请求完成人工核验"
              onSubmit={(val) => {
                setLastPromptValue(val);
                setPromptOpen(false);
                toast.success("已接收 PromptDialog 表单提交");
              }}
            />
          </CardContent>
        </Card>
      </section>

      {/* 7. 内容展示与代码块 */}
      <section id="ds-content" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>7. 内容容器、表格、代码块与 Markdown 渲染</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <Card variant="default">
                <CardHeader><CardTitle>Default Card</CardTitle></CardHeader>
                <CardContent className="text-xs text-[var(--hp-text-secondary)]">常规主表面内容容器。</CardContent>
              </Card>
              <Card variant="sunken">
                <CardHeader><CardTitle>Sunken Card</CardTitle></CardHeader>
                <CardContent className="text-xs text-[var(--hp-text-secondary)]">下沉辅助背景区。</CardContent>
                <CardFooter className="text-[11px] text-[var(--hp-text-muted)]">带底栏分隔线</CardFooter>
              </Card>
            </div>

            <Blockquote author="HelloPit UI 规范">
              高信息密度社区避免过度嵌套圆角阴影卡片，优先使用细边框与 1px 分割线建立阅读节奏。
            </Blockquote>

            <div className="text-xs text-[var(--hp-text-secondary)]">
              行内代码样式：<InlineCode>pnpm typecheck</InlineCode> 与独立高亮代码块：
            </div>
            <CodeBlock code={SAMPLE_TS_CODE} language="ts" filename="verifyNodeAccess.ts" />

            <MarkdownRenderer html={SAMPLE_HTML} />

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>模块名称</TableHead>
                  <TableHead>层级边界</TableHead>
                  <TableHead>状态</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-mono">discussion</TableCell>
                  <TableCell>帖子、回复楼层、补充内容与安全渲染</TableCell>
                  <TableCell><Badge variant="success">稳定</Badge></TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-mono">marketplace</TableCell>
                  <TableCell>交易意向与五态交易记录</TableCell>
                  <TableCell><Badge variant="trade">活跃</Badge></TableCell>
                </TableRow>
              </TableBody>
            </Table>

            <div className="grid gap-4 md:grid-cols-2">
              <ImagePreview
                src="/icon.svg"
                alt="HelloPit 品牌图标预览"
                caption="点击可弹出灯箱预览"
                thumbnailClassName="h-24 w-24 p-3"
              />
              <FileAttachment name="DESIGN-SYSTEM-2.0.md" mimeType="text/markdown" sizeLabel="18 KB" href="/design-system" />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 8. 社区业务组件 */}
      <section id="ds-community" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>8. 社区讨论业务组件</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <TrustLevelBadge trustLevel={0} />
              <TrustLevelBadge trustLevel={3} />
              <TrustLevelBadge trustLevel={6} />
              <UserRoleBadge role="moderator" />
              <UserRoleBadge role="admin" />
              <UserIdentity author={SAMPLE_TOPIC.author} role="member" showAvatar />
            </div>

            <UserProfile
              username="alice_dev"
              displayName="Alice"
              trustLevel={4}
              role="moderator"
              creditTotal={1280}
              createdAt="2026-01-10T08:00:00.000Z"
              bio="基础架构工程师，关注 Next.js 全栈与分布式系统可观测性。"
            />

            <div className="overflow-hidden rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]">
              <TopicItem item={SAMPLE_TOPIC} />
            </div>

            <div className="overflow-hidden rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]">
              <TopicHeader topic={SAMPLE_TOPIC} />
            </div>

            <CommentThread header={<span className="text-xs font-semibold">回复列表（CommentThread）</span>}>
              <ReplyItem reply={SAMPLE_REPLY} isOp={false} />
            </CommentThread>
          </CardContent>
        </Card>
      </section>

      {/* 9. 商家业务组件 */}
      <section id="ds-merchant" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>9. 商家主体与认证组件</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <MerchantVerificationBadge merchantType="individual" badgeScope="个人核验" />
              <MerchantVerificationBadge merchantType="business" badgeScope="企业核验" />
              <MerchantStatusBadge status="verified" />
              <MerchantStatusBadge status="pending_verification" />
              <MerchantStatusBadge status="suspended" />
              <MerchantMemberRoleBadge role="owner" />
              <MerchantMemberRoleBadge role="trade_manager" />
              <MerchantIdentity merchant={SAMPLE_MERCHANT} />
            </div>

            <MerchantProfileCard
              merchant={SAMPLE_MERCHANT}
              reputationSummary={{
                totalPublished: 18,
                positiveCount: 17,
                neutralCount: 1,
                negativeCount: 0,
                positiveRatePercent: 94,
              }}
            />

            <div className="overflow-hidden rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface)]">
              <MerchantDirectoryItem
                merchant={{
                  publicId: SAMPLE_MERCHANT.publicId,
                  slug: SAMPLE_MERCHANT.slug,
                  displayName: SAMPLE_MERCHANT.displayName,
                  merchantType: SAMPLE_MERCHANT.merchantType,
                  operatingStatus: SAMPLE_MERCHANT.operatingStatus,
                  bio: SAMPLE_MERCHANT.bio,
                  viewerRole: "owner",
                }}
              />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 10. 轻量交易组件 */}
      <section id="ds-trade" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>10. 轻量交易记录与流转组件</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <TradeTypeBadge kind="sell" />
              <TradeTypeBadge kind="service" />
              <TradeTypeBadge kind="buy" />
              <TradeStatusBadge status="InProgress" />
              <TradeStatusBadge status="CompletionPending" />
              <TradeStatusBadge status="Completed" />
              <TradeIntentStatusBadge status="Pending" />
              <TradeIntentStatusBadge status="Accepted" />
              <TradePartyIdentity party={SAMPLE_TX.seller} roleLabel="卖方" />
            </div>

            <TradeTransactionCard transaction={SAMPLE_TX} />
            <CompletionConfirmation claim={SAMPLE_CLAIM} isViewerClaimantParty={false} />
            <ProgressUpdate update={SAMPLE_PROGRESS} />
            <TransactionTimeline events={SAMPLE_TX_EVENTS} />
          </CardContent>
        </Card>
      </section>

      {/* 11. 管理治理组件 */}
      <section id="ds-admin" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>11. 管理后台与可观测性组件</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <StatusIndicator tone="success" label="PostgreSQL 正常" />
              <StatusIndicator tone="warning" label="待审队列 3 项" />
              <StatusIndicator tone="error" label="白名单保护锁定" />
              <StatusIndicator tone="info" label="Worker 队列在线" />
            </div>

            <StatisticsPanel
              items={[
                { label: "设计原语组件", value: 38, hint: "覆盖基础交互与导航" },
                { label: "业务组合模块", value: 4, hint: "社区 / 商家 / 交易 / 管理" },
                { label: "支持主题模式", value: "2 套", hint: "浅色纸感 + 深色石墨" },
                { label: "零原生弹窗", value: "100%", hint: "全面替换为 Radix Dialog" },
              ]}
            />

            <FilterBar actions={<Button size="sm" variant="outline"><Layers className="h-3.5 w-3.5" /> 重置筛选</Button>}>
              <span className="text-xs font-medium text-[var(--hp-text-secondary)]">筛选栏 FilterBar</span>
              <Badge variant="subtle">状态：全部</Badge>
            </FilterBar>

            <SearchPanel
              value={searchQuery}
              onChange={setSearchQuery}
              onSubmit={(e) => {
                e.preventDefault();
                toast.info(`已检索：${searchQuery || "全部记录"}`);
              }}
            />

            <AdminDataTable
              rows={[{ id: "node-1", name: "技术讨论", status: "运行中" }]}
              rowKey={(r) => r.id}
              columns={[
                { key: "id", header: "标识", cell: (r) => <span className="font-mono">{r.id}</span> },
                { key: "name", header: "名称", cell: (r) => r.name },
                {
                  key: "status",
                  header: "状态",
                  cell: (r) => (
                    <span className="inline-flex items-center gap-1 text-[var(--hp-success-fg)]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {r.status}
                    </span>
                  ),
                },
              ]}
            />

            <AuditLogViewer logs={SAMPLE_AUDIT_LOGS} />
          </CardContent>
        </Card>
      </section>

      {/* 12. 加载与异常态 */}
      <section id="ds-states" className="scroll-mt-16">
        <Card>
          <CardHeader>
            <CardTitle>12. 加载、进度、空状态与异常视图</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] p-3">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-full" />
                <div className="flex items-center gap-3 pt-1">
                  <Spinner size="sm" />
                  <Progress value={68} label="同步进度" className="flex-1" />
                </div>
              </div>
              <LoadingState label="正在同步远端治理日志..." />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <EmptyState
                compact
                title="暂无筛选结果"
                description="可尝试调整版块或时间范围条件。"
                action={<Button size="xs" variant="outline"><FolderKanban className="h-3 w-3" /> 查看全部</Button>}
              />
              <ErrorState
                compact
                title="连接服务超时"
                description="请确认 PostgreSQL 与 Redis 容器状态正常。"
                action={<Button size="xs" variant="destructive">重新加载</Button>}
              />
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
