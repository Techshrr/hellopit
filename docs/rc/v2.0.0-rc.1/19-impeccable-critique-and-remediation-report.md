# HelloPit V2.0.0-rc.1 — 双视角 `/impeccable critique` 产品质量审查与整改交付报告

- **审查方法**：独立双视角评审（`Method: dual-agent (A: 619f5cdc-7a5b-430a-8b3f-7ed37e0851aa · B: 202f0af7-3c73-49e4-ac68-95935b9f1b22)`）
  - **视角 A**：资深产品设计总监 + 中文互联网产品经理 / UX Writer + 真实用户代表（评估品牌辨识度、视觉层级、认知负荷、情感旅程、中文阅读习惯与法律文本质量）
  - **视角 B**：前端设计工程师 + Impeccable Detector CLI + Playwright 全角色量化探针（33 组页面 × 视口 × 主题实测与 9 条 Staging 公开路由渲染扫描）
- **整改范围**：覆盖访客、普通会员、个人/企业商家、版主及管理员 5 类角色全旅程、全站 UI 组件、64 封系统邮件模板与 8 份独立法律政策文档。

---

## 一、整改前独立审查基线（Baseline Critique）

### 1.1 Nielsen 十项可用性启发式评分与认知负荷基线（视角 A）

| # | 可用性启发原则 | 评分（0–4） | 整改前核心问题 |
| :---: | :--- | :---: | :--- |
| 1 | 系统状态可见性 | 3 | Turnstile 加载空白无骨架；帖子裂图无降级；时间多处裸露 `UTC` |
| 2 | 系统与真实世界匹配 | 2 | 充斥工程术语与状态机枚举（`追加式不可变账本`、`双盲盲态`、`InProgress`、`Completed`、`Owner`、`TL` 等） |
| 3 | 用户控制与自由 | 2 | 注册拦截缺引导；高敏重验证无直达入口；成员转移靠手输内部 ID |
| 4 | 一致性与标准 | 2 | “主题/频道/行为准则”混用；**64 封邮件页脚硬编码 `/legal/terms` 与 `/legal/privacy` 全量 404**；后台卡片编号错乱（1/2/2/3/4/5A/5B/6） |
| 5 | 防错设计 | 2 | 商家认证“提交”放在“上传”之前，且与红按钮“主动退出商家资格”并排；交易“单方终止”与“声明完成” 50/50 并排；`docSlug` 手输易错 |
| 6 | 识别而非回忆 | 2 | 审核队列无目标帖/交易跳转链接；版块移动与国家代码靠手填缩写 |
| 7 | 灵活性与使用效率 | 2 | 管理与审核多靠手填 ID 与裸 JSON；移动置顶轮播条挤压标题仅剩 7 字 |
| 8 | 审美与极简设计 | 2 | AI 模板化 Slate/Cobalt 配色；Staging 遗留纯蓝测试 `logo_light` 致全站丢品牌名；首页与商家主页信息重复；法律详情 `<pre>` 裸显示 Markdown |
| 9 | 帮助用户从错误中恢复 | 2 | 邮箱白名单限制未前置说明；Turnstile 异常无原地重试 |
| 10 | 帮助与文档 | 1 | `/help` 过于工程简陋；8 份法律政策均为 `0.1.0-template` 两行占位符 |
| — | **合计与认知负荷** | **20 / 40** | **8 项认知负荷清单 `7 / 8 FAIL`** |

### 1.2 自动化检测与无障碍基线（视角 B）

- **Impeccable Detector（9 条 Staging 公开路由）**：
  - 桌面 `1440×900`：**29 条（21 Primary / 8 Advisory）** —— `low-contrast` 15、`undersized-ui-text` 7、`nested-cards` 3、`tiny-text` 3、`flat-type-hierarchy` 1；
  - 移动 `390×844`：**23 条（15 Primary / 8 Advisory）**。
- **Playwright 量化实测突出缺陷**：
  - 暗色模式下 `NotificationBell` 未读角标对比度仅 **1.92:1**，`AdminShell` 移动端激活 Tab 仅 **2.98:1**；
  - `Input`/`Textarea` placeholder 对比度 **3.2:1**；`Alert` Warning 正文因 `opacity-95` 跌至 **4.46:1**；
  - 首页 `<h1>` 14px 小于列表 `<h2>` 15px（层级倒挂）；
  - 个人中心 `/settings` 密码区 `lg:grid-cols-3` 下出现字符与眼睛按钮重叠截断（`新密码（至少 👁`）。

---

## 二、核心整改实施矩阵（P0–P3 全覆盖）

### 2.1 品牌视觉重塑与基础组件系统性修缮

1. **HelloPit 专属视觉语言「纯净中性灰白 × 极简炭黑 + 克制交互蓝」**：
   - 更新 [globals.css](file:///D:/Project/www.hellopit.com/src/app/globals.css)、[tokens.ts](file:///D:/Project/www.hellopit.com/src/design-system/tokens.ts) 与 [brand-icons.tsx](file:///D:/Project/www.hellopit.com/src/components/ui/brand-icons.tsx)，告别模板化配色，确立纯净中性纸白画布（`#F8F9FA` / `#0B0D10`）配极简炭黑主行动色（`#111827` / `#F3F4F6`）与克制交互蓝（`#2563EB` / `#60A5FA`）。
   - 修复 [SiteBrandMark.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/SiteBrandMark.tsx) 默认旁显站名与加载失败自动回退默认徽标，并在 Staging 清理纯蓝测试 `logo_light` 资产。
2. **对比度、字阶与触控热区彻底达标**：
   - 修复 `Input` / `Textarea` placeholder 去透明度、`Alert` 去 `opacity-95` 与 `--hp-warning-fg: #9a4109`、`NotificationBell` 独立 `--hp-badge-danger-bg`、`AdminShell` 移动高亮态与 `aria-current="page"`、`Button` / `UpvoteButton` 禁用态及未登录交互提示；
   - 首页 `<h1>` 升至 `18px–20px`（严格高于 `<h2>` 15px）；全站清除 `10px` 徽标（`Badge sm` 统一升至 `12px`）；移动端触发器统一 `h-10 w-10` 以上热区，Checkbox 增加 `before:-inset-2.5` 隐形热区扩展；`Avatar` 引入确定性 6 色柔和首字母调色板。
3. **布局去重与专注阅读模式**：
   - 首页通过 `hideSidebarNodes` 去重侧栏重复版块卡片；游客侧栏统一单一主行动入口「加入社区」；帖子详情增加「复制链接」与版块上下文信息卡，修复裂图优雅降级、引用浮层 `Escape` 关闭；
   - 移动端 `PinnedTopicCarousel` 采用响应式两行排布完整展示置顶标题且保留切换按钮，`SiteFooter` 在移动端隐藏键位提示；
   - `/help`、`/about`、`/legal` 与 `/legal/[slug]` 使用 `hideSidebar` 进入专注阅读排版（`leading-7`）；`/settings` 顶部新增 4 分区锚点导览，密码安全卡片改为全宽不截断；`/register` 增加邮箱白名单提前提示与 `TurnstileWidget` 固定高度骨架及 8 秒超时重试。
4. **防错交互与全角色工作效率升级**：
   - **商家流程**：新增常用国家/地区下拉与个性网址预览；`MerchantManageClient` 认证流重构为「第 1 步上传材料 → 第 2 步说明提交」，红色「主动退出商家资格」隔离到底部独立「危险操作」卡，成员所有权转移改为下拉选择现有成员，邀请令牌表单默认折叠；[merchants/[slug]/page.tsx](file:///D:/Project/www.hellopit.com/src/app/merchants/[slug]/page.tsx) 合并重复徽章并取消嵌套表格边框。
   - **交易协作**：`TransactionDetailClient` 新增 3 阶段流程条，聚焦正向完成确认，将「单方终止记录」与「交易异常举报」收纳到折叠区块；未完成时不铺满空白评价区。
   - **版主与管理员**：`ModerationWorkbenchClient` 支持下拉选择移动目标版块、禁言预设时长与直达被举报帖子/交易链接；`AdminConsoleClient` 消除错乱数字编号与旧词「频道」；`AdminV2GovernancePanels` 改用 8 份法律政策预设下拉；`AuditLogViewer` 通过 `formatAuditStateSummary` 将 `beforeState`/`afterState` JSON 自动渲染为简体中文状态摘要。

### 2.2 中文产品语言与 64 封邮件模板全量净化

- 修复 [email-templates.ts](file:///D:/Project/www.hellopit.com/src/modules/notification/email-templates.ts) 页脚 `/legal/terms` 与 `/legal/privacy` 404 死链为 `/legal/terms-of-service` 与 `/legal/privacy-policy`；
- 清除 `zh-CN` 64 封邮件正文与 UI（含 `labels.ts` 补全 `pending_verification` → 「待认证」、`TradeIntentsWorkspace` `ACCEPTED` → 中文说明）中残余的 `InProgress`、`Completed`、`Cancelled`、`Expired`、`Disputed`、`Suspended`、`Withdrawn`、`Trade Topic`、`Owner`、`Editor`、`TL`、`Trust Level`、`UTC`、`409`、`#50/#51` 等工程标识符；
- 更新 [PRODUCT-LANGUAGE-GUIDELINES.md](file:///D:/Project/www.hellopit.com/docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md) 至 V3.0，并在 [v2-email-templates.unit.test.ts](file:///D:/Project/www.hellopit.com/tests/unit/v2-email-templates.unit.test.ts) 与 [labels-zh-cn.unit.test.ts](file:///D:/Project/www.hellopit.com/tests/unit/labels-zh-cn.unit.test.ts) 增加自动化防回归断言。

### 2.3 8 份独立法律政策正文草案与三栏阅读器

- 在 [default-policies.ts](file:///D:/Project/www.hellopit.com/src/modules/legal/default-policies.ts) 为全部 8 份政策撰写基于真实系统边界（无资金托管/担保、GitHub/Google OAuth、Turnstile、R2 AES-256-GCM 敏件、双盲评价、信任等级与积分、社区举报联动）的完整简体中文草案（`0.9.0-draft`），不虚构运营主体、地址与适用管辖法域，全部待确认事项集中汇总于 [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md)；
- 升级 [service.ts](file:///D:/Project/www.hellopit.com/src/modules/legal/service.ts) 在无定制版本时幂等升级 `0.1.0-template` 至 `0.9.0-draft`；新建 [LegalDocumentReader.tsx](file:///D:/Project/www.hellopit.com/src/components/legal/LegalDocumentReader.tsx) 与重构 `/legal`、`/legal/[slug]` 页面，实现分级目录、左栏 8 政策切换、安全 Markdown 精排、右栏 sticky 本页 TOC、折叠版本历史与 SHA-256 校验。

---

## 三、整改前后量化对比与视觉查验

### 3.1 Impeccable Detector URL 复测对比（9 条 Staging 公开路由）

| 检测维度（9 条公开路由合计） | 整改前（桌面 `1440×900` / 移动 `390×844`） | 整改后（桌面 `1440×900` / 移动 `390×844`） | 改善情况 |
| :--- | :---: | :---: | :--- |
| **总命中数（Primary / Advisory）** | 29 (21 / 8) / 23 (15 / 8) | **4 (4 / 0) / 5 (5 / 0)** | **-86% / -78%** |
| `low-contrast` | 15 (7 / 8) / 8 (0 / 8) | **0 / 0** | **100% 清零** |
| `undersized-ui-text` | 7 (7 / 0) / 7 (7 / 0) | **0 / 0** | **100% 清零** |
| `tiny-text` | 3 (3 / 0) / 3 (3 / 0) | **0 / 0** | **100% 清零** |
| `flat-type-hierarchy` | 1 (1 / 0) / 1 (1 / 0) | **0 / 0** | **100% 清零** |
| `nested-cards` | 3 (3 / 0) / 4 (4 / 0) | **3 / 4**（含 1 误报代码块 + Card 内 Alert） | 商家评价表嵌套边框已清零 |
| `side-tab` | 0 / 0 | **1 / 1**（法律正文 `blockquote` 左边框） | 轻提示样式待定或保持 |

### 3.2 代表性页面整改前后对比索引

16 张全角色 `after_shots/` 全部经由真实浏览器采集并通过人工逐张查验（均 `0` 处横向溢出，主页 `h1 = 20px > h2 = 15px`）：
- **首页（亮/暗/移动端）**：展示极简炭黑 + 克制交互蓝 BrandMark、左侧独立导航与简洁动态区、两行移动置顶条与精确相对时间；
- **法律中心与正文详情**：由 2 行 `0.1.0-template` 原始 Markdown `<pre>` 升级为三栏专业法律阅读体验与完整 `0.9.0-draft` 条款正文；
- **个人中心 / 商家管理 / 交易详情 / 管理后台**：修复密码输入框截断、认证 Step 1→2 防错流程、交易 3 阶段条与危险操作收纳，并在二次查验时补齐 `pending_verification → 待认证` 映射与后台术语润色。

---

## 四、遗留与上线前待确认项（不隐瞒）

1. **8 份法律政策仍属 `0.9.0-draft` 草案**：须在正式商业上线前逐项完成 [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md) 的 14 项待定要素（L-01 至 L-14），并经适用法域执业律师审核定稿后通过 `/admin` 发布正式 `1.0.0` 版本。
2. **代码仓库冻结约束**：未合并 `main`、未打正式 Tag/Release、未部署至生产环境。
