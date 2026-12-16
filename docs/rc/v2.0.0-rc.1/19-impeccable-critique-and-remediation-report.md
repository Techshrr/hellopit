# HelloPit V2.0.0-rc.1 — 双视角 `/impeccable critique` 产品质量审查与整改交付报告

- **审查方法**：独立双视角评审（最新复测：`Method: dual-agent` · 视角 A `ec18c55a-d120-43a3-b3a7-3d831b9e6051` · 视角 B `015dae86-1fd8-4448-ab49-09ad2897ed32`）
  - **视角 A**：资深产品设计总监 × 中文互联网产品经理 / 真实用户代表（评估品牌辨识度、信息架构、6 套布局壳层、三空间分离、中文习惯、相对时间与法律可读性）
  - **视角 B**：前端设计工程师 × Impeccable Detector CLI × Playwright 20 页跨角色全链路像素探针
- **整改范围**：覆盖访客、普通会员、个人/企业商家、版主及管理员完整使用旅程、全站 UI 组件与布局架构、64 封系统邮件模板与 8 份独立法律政策文档。

---

## 一、整改前审查基线（Baseline Critique）

- **架构与视觉模板化问题**：全站机械套用仿参考站的双层顶部栏 + 右侧栏框架；法律页面页眉与正文未对齐且存在 5 层套框；个人主页直接暴露数据库成员编号与设置杂项；所有设置功能堆积在同一超长页面；搜索框因全局 `:focus-visible` 规则与输入边框叠加产生双环。
- **Impeccable Detector 初始基线（9 条 Staging 公开路由）**：
  - 桌面 `1440×900`：**29 条（21 Primary / 8 Advisory）** —— `low-contrast` 15、`undersized-ui-text` 7、`nested-cards` 3、`tiny-text` 3、`flat-type-hierarchy` 1；
  - 移动 `390×844`：**23 条（15 Primary / 8 Advisory）**。
- **中文产品语言与法律文档基线**：存在 `daily_checkin` / `checkin`、原始 User-Agent、ISO/IANA 术语、`多方式登录凭据与安全绑定` / `活跃登录会话` 等工程直译词；8 份法律政策最初仅为两行 `0.1.0-template` 占位符。

---

## 二、核心架构与视觉语言彻底整改（提交 `01f8518` & `8aa4b89`）

### 2.1 原创视觉语言与 6 套独立页面壳层架构

1. **「纯净中性灰白 × 极简炭黑 + 克制交互蓝」视觉系统**：
   - 更新 [globals.css](file:///D:/Project/www.hellopit.com/src/app/globals.css)、[tokens.ts](file:///D:/Project/www.hellopit.com/src/design-system/tokens.ts) 与 [brand-icons.tsx](file:///D:/Project/www.hellopit.com/src/components/ui/brand-icons.tsx)，确立纯净中性纸白/深炭画布（`#F8F9FA` / `#0B0D10`）、极简炭黑主行动色（`#111827` / `#F3F4F6`）、克制交互蓝焦点与高亮（`#2563EB` / `#60A5FA`）以及校准后 `>= 5.5:1` 对比度的辅助文字 `--hp-text-muted: #596270`。
   - 将全局 `:focus-visible` 规则放入 `@layer base`，彻底消除搜索输入框双层外轮廓；优化 [AppHeader.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/AppHeader.tsx) 与 [NotificationBell.tsx](file:///D:/Project/www.hellopit.com/src/components/notification/NotificationBell.tsx)，使 390px 已登录移动顶栏均匀留白且保持 40px 触控热区。
2. **彻底告别参考站布局复用，拆分 6 套任务导向布局壳层**：
   - **社区发现壳层**（[CommunityShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/CommunityShell.tsx)）：单行顶栏 + 左侧固定分类与版块树 + 中央宽幅信息流 + 右侧精简动态与今日热议（服务 `/`、`/n/[slug]`、`/search`）。
   - **沉浸阅读壳层**（[ReadingShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/ReadingShell.tsx)）：专注阅读正文、语法高亮代码块与线性回复，右侧仅留轻量上下文卡片（服务 `/t/[publicId]`）。
   - **公开名片壳层**（[ProfileShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/ProfileShell.tsx)）：居中通栏名片 + 标签页，彻底移除社区侧栏（服务 `/u/[username]`、`/merchants/[slug]`）。
   - **个人工作台壳层**（[WorkspaceShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/WorkspaceShell.tsx) 及 [TradeWorkspaceShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/TradeWorkspaceShell.tsx)、[MerchantWorkspaceShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/MerchantWorkspaceShell.tsx)）：左侧功能导航 + 右侧宽阔操作台（服务 `/center`、8 个 `/settings/*` 子路由、交易意向与记录、商家管理与消息/举报中心）。
   - **文档与规则壳层**（[DocsShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/DocsShell.tsx) + [LegalDocumentReader.tsx](file:///D:/Project/www.hellopit.com/src/components/legal/LegalDocumentReader.tsx)）：独立顶栏（无社区搜索框与论坛分类横条）、`max-w-6xl` 页眉正文严格等宽对齐、清除多余多层套框与 `blockquote` 伪边栏触发。
   - **后台治理壳层**（[AdminShell.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminShell.tsx)）：9 分组侧栏 + 隔离顶栏 + 高敏密码重验证守卫。

### 2.2 用户三空间明确划分与 8 分区账号设置

- **公开个人主页**（`/u/[username]` + [PublicProfileTabs.tsx](file:///D:/Project/www.hellopit.com/src/components/profile/PublicProfileTabs.tsx)）：新增 `accounts.bio` 迁移（[0036_account_public_bio.sql](file:///D:/Project/www.hellopit.com/drizzle/0036_account_public_bio.sql)）与 `/api/v1/auth/profile`，展示头像、用户名、简介、加入月份、等级、公开帖子/回复与认证商家；**严格隐藏私人邮箱、内部编号、登录设备与内部账户状态**（封禁账号保留合规封禁标识）。
- **个人中心**（`/center`）：作为个人社区事务仪表盘，集中管理我的帖子与回复、收藏与屏蔽、我的积分与每日签到、站内通知与个人交易/商家快捷概览。
- **账号设置 8 个独立分类子路由**（`src/app/settings/{profile,security,connections,sessions,notifications,region,privacy,delete-account}/page.tsx` + 兼容 `/settings` 与 `/settings/notifications/email`）：各敏感修改内置可复用重验证横幅 [SettingsReauthBanner.tsx](file:///D:/Project/www.hellopit.com/src/components/settings/SettingsReauthBanner.tsx)。

### 2.3 中文产品语言自然化与 8 份独立法律政策正文

- **相对时间与人类可读表单体验**：新增 [time.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/time.ts)（输出 `刚刚`、`13 分钟前`、`1 天 8 小时 31 分钟前` 等，鼠标悬停显示完整精确日期）、[locale-selectors.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/locale-selectors.ts)（全站时区、地区偏好及商家入驻国家统一采用可搜索中文 Combobox，公开商家主页展示 `中国大陆 (CN)` 全称）与 [user-agent.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/user-agent.ts)（`/settings/sessions` 将原始 UA 解析为 `桌面电脑 · macOS 10.15.7 · Chrome 131`）。
- **全站语言规范与精简页脚**：[SiteFooter.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/SiteFooter.tsx) 保留管理员可配置品牌资产、简介、联系邮箱与版权声明，移除「简体中文版」「全部 8 项」、测试环境声明及常驻键位条（键位说明收敛至 `/help#shortcuts`）。
- **8 份完整中文法律政策草案（`0.9.0-draft`）**：基于真实系统边界撰写（无资金托管/担保、GitHub/Google OAuth、Turnstile、R2 AES-256-GCM 敏件、双盲评价、信任等级与举报处理），未确认主体要素集中记录于 [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md)。

---

## 三、最新双视角 `/impeccable critique` 独立评估与量化对照

### 3.1 Impeccable Detector URL 全阶段对比（9 条 Staging 公开路由）

| 检测维度（9 条公开路由合计） | 最初基线（桌面 / 移动） | 最新 Staging 实测（`8aa4b89`，桌面 `1440×900` / 移动 `390×844`） | 改善情况 |
| :--- | :---: | :---: | :--- |
| **总命中数（Primary / Advisory）** | 29 (21 / 8) / 23 (15 / 8) | **1 (1 / 0) / 2 (2 / 0)** | **-96.6% / -91.3%** |
| `low-contrast` | 15 / 8 | **0 / 0** | **100% 清零** |
| `undersized-ui-text` | 7 / 7 | **0 / 0** | **100% 清零** |
| `tiny-text` | 3 / 3 | **0 / 0** | **100% 清零** |
| `flat-type-hierarchy` | 1 / 1 | **0 / 0** | **100% 清零** |
| `side-tab` | 0 / 0 | **0 / 0** | **100% 洁净** |
| `nested-cards` | 3 / 4 | **1 / 2**（1 处帖子 SQL 代码块误报 + 1 处移动端商家卡片条目） | 法律页与商家评价表套框清零 |

### 3.2 最新 Nielsen 十项可用性启发评分（双视角独立打分）

| # | Nielsen 可用性启发原则 | 视角 A（产品设计总监） | 视角 B（前端设计工程师） | 双视角要点摘要 |
| :---: | :--- | :---: | :---: | :--- |
| 1 | 系统状态可见性 | 4 / 5 | 4 / 5 | 单蓝聚焦环、通知角标、交易 3 阶段条与当前设备徽标直观；原生上传控件与部分禁用按钮对比可微调 |
| 2 | 系统与真实世界匹配 | **5 / 5** | **5 / 5** | 纯正现代简体中文、精准相对时间与商家国别全称，零工程枚举泄漏 |
| 3 | 用户控制与自由 | 4 / 5 | 4 / 5 | 三空间互通、设备强制下线、随时退回/返回社区；移动设置页首屏可加直达个人中心链 |
| 4 | 一致性与标准 | 4 / 5 | **5 / 5** | 6 套壳层与双主题令牌高度统一；个人中心首屏存在顶栏与标题栏两个「发布新帖」黑色主按钮 |
| 5 | 防错设计 | 4 / 5 | 4 / 5 | 危险操作隔离、180 天冷却提醒、高敏密码重验证严密；后台部分合规定位框建议补充外置 `<label>` |
| 6 | 识别而非回忆 | 4 / 5 | **5 / 5** | 法律右侧 TOC、地区中英简码搜索、帮助中心快捷键表完善 |
| 7 | 灵活性与使用效率 | 4 / 5 | 4 / 5 | 快捷键、代码块一键复制、Combobox 检索高效；移动端列表长标题建议放宽至两行 |
| 8 | 审美与极简主义设计 | 4 / 5 | 4 / 5 | 中性灰白与暗色分层克制耐看；交易详情只读历史区与商家列表子框可进一步压平 |
| 9 | 帮助用户识别、诊断与恢复 | 4 / 5 | 4 / 5 | 退回超时回滚与注销后果说明清晰 |
| 10 | 帮助与文档 | 4 / 5 | **5 / 5** | 三栏法律阅读器、帮助中心与全站页脚直达链完整可用 |
| — | **独立总分** | **41 / 50** | **44 / 50** | **双视角一致确认：0 个 P0、0 个 P1，达到生产级产品架构水准** |

### 3.3 20 页全角色 Staging 实机运行截图核验

- 全部 **20 张** 最新截图（覆盖浅/暗主题、桌面 `1440×900` 与移动 `390×844`、访客/会员/商家/管理员）经 Playwright 实测 **0 处横向溢出**（`scrollWidth === innerWidth`），且每页主标题 `h1` 严格大于二级标题 `h2`：
  - 首页与社区发现：`v2-after-01`（亮色）、`v2-after-02`（深色）、`v2-after-03`（搜索聚焦单蓝框）、`v2-after-04`（390px 移动流）
  - 内容与规则阅读：`v2-after-05`（帖子沉浸阅读 + SQL 代码块）、`v2-after-06`（法律文档三栏等宽对齐）、`v2-after-09`（帮助中心含快捷键说明）
  - 用户三空间分离：`v2-after-07`（`/u/rc_member2` 公开主页，无隐私泄漏）、`v2-after-10`（`/center` 个人中心概览）、`v2-after-11..15`（`/settings/{profile,connections,sessions,region}` 桌面与 390px 移动端）
  - 商家与交易协作：`v2-after-08`（商家公开页中文地区全称）、`v2-after-16`（交易详情工作台）、`v2-after-17`（商家主体管理）、`v2-after-18`（商家入驻国家 Combobox）
  - 后台运营：`v2-after-19`（管理后台运营概览）、`v2-after-20`（法律与合规分组）

---

## 四、诚实记录遗留项与上线前待办（不隐瞒）

1. **8 份法律政策仍属 `0.9.0-draft` 草案（阻塞正式商用上线）**：正式发布生产前须逐项完成 [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md) 的 14 项待定要素（L-01 至 L-14），并经适用法域执业律师审核定稿后在 `/admin?section=compliance` 发布 `1.0.0` 正式版本；同时替换 Staging 页脚的测试联系邮箱。
2. **双视角识别的 P2/P3 可选持续优化项（非阻塞）**：
   - **P2**：管理后台合规长表单补充显式外置 `<label>`、移动端首页标题放宽至 `line-clamp-2`、`/transactions/[publicId]` 历史声明卡片默认折叠压平、移动端设置横向标签补充右端渐隐提示及跨空间短链、`/center` 去除重复黑色「发布新帖」按钮。
   - **P3**：商家公开页名下列表条目去除内嵌边框改为 `divide-y`（以彻底消除最后 1 条真实 `nested-cards` 检测命中，同时在规则中豁免 `.hp-code-block`）、自定义封装认证文件上传触发按钮、统一「创建账号 / 注册」词组与商家入驻表单两栏宽度节奏。
3. **代码仓库冻结约束**：`rc/v2.0.0-rc.1` 尚未合并 `main`、未打正式 Tag/Release、未部署至生产环境。
