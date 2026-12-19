# HelloPit V2 最终产品体验精修与发布前综合验收报告

- **验收版本**：`v2.0.0-rc.1`（承接基线 `066d78e`）
- **验收分支**：`rc/v2.0.0-rc.1`（严禁合并 `main`，未创建正式 Release/Tag，未部署生产环境，未重连旧 Staging `104.156.252.253`）
- **综合结论**：`READY WITH CONFIGURATION & LEGAL REVIEW GATES`（**核心代码、微交互、精确到分钟相对时间、头像闭环、全站中文文案与双视角视觉整改已落地并通过自动化与实拍核验；8 份法律政策仍为 `0.9.0-draft` 草案，本地 Staging 备份尚未完成 R2 归档，Firefox 无头复测出现超时待关注，正式上线前须完成配置与法务门禁**）

---

## 一、本轮四阶段产品体验精修汇总

### 1.1 微交互、差异化壳层/页脚与首页去重
- **动效与排版细节**（[globals.css](file:///D:/Project/www.hellopit.com/src/app/globals.css)、`src/components/ui/{dropdown-menu,popover,dialog,sheet,tooltip}.tsx`）：补充 `--hp-ease-drawer`、`caret-color`、亮暗自适应细滚动条、Radix 锚点感知弹层动画（`130ms–220ms`）、仅精细指针设备生效的 `.hp-hover-lift`、行内代码 `box-decoration-break: clone`；全部动效尊重 `prefers-reduced-motion: reduce`。
- **差异化页脚变体**（[SiteFooter.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/SiteFooter.tsx)）：新增 `variant?: "full" | "compact"`；社区首页保留完整品牌页脚，`ReadingShell` / `ProfileShell` / `WorkspaceShell` / `DocsShell` 统一切换为紧凑单行页脚；管理后台独立壳层不使用公共页脚。
- **首页「今日热议」去重**（[CommunityShell.tsx](file:///D:/Project/www.hellopit.com/src/components/layout/CommunityShell.tsx)）：过滤仅保留真实互动帖子（`replyCount > 0 || upvoteCount > 0`），按热度取前 5 条展示等宽排名与回复/点赞数；无热议时保持友好空状态提示。
- **个人中心概览收口**（[page.tsx](file:///D:/Project/www.hellopit.com/src/app/center/page.tsx)）：将 4 张独立统计卡片整合为单条分隔式水平概览条，改为紧凑横向「每日签到」条，修正「发帖 / 收藏」图标为 `FileText`，并补齐「发布第一篇帖子」与「前往交易专区」空状态引导按钮。

### 1.2 精确到分钟、自动刷新的相对时间组件
- **时间格式工具**（[time.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/time.ts)）：严格遵循产品要求，保留天、小时、分钟完整精度（`刚刚`、`5 分钟前`、`2 小时 35 分钟前`、`1 天 3 小时 48 分钟前`、`7 天 12 小时 26 分钟前`），禁用「昨天 / 几天前 / 约」等模糊表达；新增 `formatExactTimeInZoneCn` 遵循用户时区（无效时区回退 `Asia/Shanghai`）。
- **共享客户端组件**（[relative-time.tsx](file:///D:/Project/www.hellopit.com/src/components/ui/relative-time.tsx)）：提供 `TimeZoneProvider` 与 `RelativeTime`，单模块级 30 秒定时器（`document.hidden` 时暂停），悬停 `title` 显示用户时区精确时间，移动端点击切换 5 秒精确时间，`suppressHydrationWarning` + `tabular-nums`。
- **全站接入与边界**：覆盖全部 5 套业务壳层、帖子列表、帖子详情与回复列表、公开主页、个人中心、`/ruling` 公示、通知中心、交易意向及交易详情；管理审计、安全日志与法律政策生效时间保持完整绝对时间。

### 1.3 账号头像上传 / 替换 / 删除 / 默认回退闭环
- **数据库迁移**：新增 [0037_account_avatar.sql](file:///D:/Project/www.hellopit.com/drizzle/0037_account_avatar.sql) 及更新 `drizzle/meta/_journal.json`（`idx: 37`），扩展 `accounts.avatar_url` 与 `account_avatars` 表。
- **服务端安全处理**（[avatar-service.ts](file:///D:/Project/www.hellopit.com/src/modules/identity/avatar-service.ts)）：魔数校验仅允许 PNG/JPEG/WebP（拦截 SVG/HTML/XML，`<= 2MB`）；通过 `sharp` 自动旋正并居中裁剪为 `256×256` WebP，剥离 EXIF/GPS；生成 12 位 SHA-256 版本哈希；接入 Redis 限流；账号注销/匿名化时同步清理头像数据。
- **接口与前端接入**：新增 `POST`/`DELETE /api/v1/auth/avatar`（`enforceCsrf(request, { requireJsonContentType: false })`）与 `GET /api/v1/users/avatar/[publicId]`（支持 `ETag`、`304`、`nosniff`、`CSP: default-src 'none'`、`immutable`）；全站 `UserIdentity` / `UserProfile` / `TopicItem` / `UserMenu` / `AppHeader` / `DocsShell` / `/u/[username]` 均已透传 `avatarUrl`，`/settings/profile` 支持预览、上传替换、恢复默认及「预览公开主页」外链按钮。

### 1.4 简体中文产品语言精修
- 按中国互联网用户习惯完成文案优化，并同步更新 [PRODUCT-LANGUAGE-GUIDELINES.md](file:///D:/Project/www.hellopit.com/docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md)：
  - `事务概览` → `我的概览`
  - `商家入驻与主体创建` / `商家入驻创建` → `商家入驻`
  - `交易协作台` → `我的交易`
  - `交易意向工作台` → `我的交易意向`
  - `联系方式交换` → `联系方式`
  - `声明交易已完成` → `确认交易完成`
  - `强制下线` → `退出此设备`
  - `活跃登录会话` → `登录设备`
  - `该主题`（404 页面）→ `该页面或帖子`
  - 交易意向操作按钮 `进入交易工作台：<ID>` → `进入交易工作台`
- 核查 64 套邮件模板（`src/modules/notification/email-templates.ts`）：`zh-CN` 正文无裸露内部枚举或生硬术语（命中仅出现在 `en` 回退文案或 `templateId` 键名）。

---

## 二、专项功能复核结果

| 专项功能 | 核查与验证结论 | 状态 |
| :--- | :--- | :--- |
| `/ruling` 公开处罚公示 | 已接入 `<RelativeTime>`、筛选胶囊 `whitespace-nowrap`、`account_mute` 标签优化为「限制发言」，页脚说明 6 项快捷筛选与 19 类完整动作关系；脱敏展示与内部管理审计严格隔离 | 已实测验证 |
| 词级防灌水（Anti Flood） | 实测低信息量回复 `沙发！！` 触发 `429 ANTI_FLOOD_TRIGGERED`（提示「检测到低信息量灌水回复（「沙发」），请补充具体观点；本次已触发回复冷却 1 小时」），冷却期内后续回复返回 `429`；单测补充正常简短回复防误伤用例（`已复现，感谢`、`PR #42 已修`、`顶楼方案可行`） | 已实测验证 |
| 局部 `<Suspense>` 骨架屏 | 未重新引入全局 `loading.tsx`，保留局部 `<Suspense>` 流式切换与真实 HTTP 404/307/308 状态码；Playwright `realtime-and-pinned.spec.ts` 验证 `<Suspense>` 替换完成后置顶轮播正常渲染 | 已实测验证 |
| 可转移积分 Beans | 继续保持 `ADR-0017` 的 `Proposed` RFC 状态，未在本轮越界实施 | 符合预期 |
| 法律政策中心与阅读器 | `DocsShell` 已去除社区搜索框与论坛分类横条，统一 `max-w-6xl` 对齐；`LegalDocumentReader` 剥离重复 Markdown 头部元数据，改为单一清爽文档头；8 份正文仍为 `0.9.0-draft` 草案待运营主体填报与律师终审 | 草案就绪，待法务门禁 |

---

## 三、双独立视角审查与整改闭环

本轮基于全站真实运行截图（39 张 PNG）分别执行了独立双视角审查：

| 审查视角 | 评分 | P0 | P1 | 主要发现与处置 |
| :--- | :--- | :--- | :--- | :--- |
| **视角 A：设计总监** | **43.0 / 50** | 0 | 1 | `768px` 平板端缺失汉堡菜单入口；交易标签位于标题前破坏左对齐；个人中心概览与空状态引导可更紧凑 |
| **视角 B：真实用户体验 QA** | **36.0 / 50** | 0 | 1 | `ThemeToggle` 图标与 `aria-label` 在外部切换主题时不同步；`TopicThreadClient` 回复时间仍为绝对时间；`/ruling` 与 404/交易工作台细节文案需精修 |

> **说明**：两视角均建议将精确到分钟的三段相对时间简化为粗粒度表达，但依据本轮验收明确要求（保留天、小时、分钟完整精度，不得简化为「昨天 / 几天前 / 约」），**刻意保留精确到分钟格式**，仅修正了回复列表未统一接入 `<RelativeTime>` 的不一致问题。

### 已落地修复与补拍核验
1. **768px 平板端汉堡菜单**（`src/components/ui/mobile-navigation.tsx`）：`md:hidden` → `lg:hidden`；补拍 `34-home-tablet-768-light.png` 已确认左上角菜单按钮正常显现。
2. **ThemeToggle 外部主题同步**（`src/components/layout/ThemeProvider.tsx`）：新增 `MutationObserver` 监听 `document.documentElement` 的 `class` 变更；补拍实测浅色态 `aria-label="切换为夜间模式"`、深色态 `aria-label="切换为日间模式"`。
3. **帖子回复相对时间与楼层字号**（`src/components/discussion/TopicThreadClient.tsx`）：回复时间戳改用 `<RelativeTime value={reply.createdAt} />`，楼层徽章调整为 `text-xs`；补拍 `05-topic-detail-light-1440.png` 已确认显示 `1 小时 12 分钟前`、`18 分钟前`。
4. **交易标签对齐**：`[出售]` 标签移至元信息行首，帖子标题严格左对齐（`02-home-dark-1440.png`、`34-home-tablet-768-light.png` 已确认）。
5. **个人中心紧凑签到与空状态 CTA**：横向签到条、`FileText` 图标、`发布第一篇帖子` / `前往交易专区` 按钮（`20-center-overview-light-1440.png`、`27-center-empty-rookie-light-1440.png` 已确认）。
6. **管理后台标题精简**：主标题收敛为 `{currentSectionMeta.label}`（`31-admin-overview-light-1440.png` 已确认显示「运营概览」）。
7. **其他细节**：`SettingsProfileForm` 升级 `outline`「预览公开主页」按钮（含 `ExternalLink`）；`WorkspaceShell` 移动端横向滚动右侧遮罩由 `w-8` 增至 `w-12`；`/ruling` 筛选胶囊防换行；404 与交易工作台文案同步优化；Playwright 断言同步更新（`ui-remediation.spec.ts` 与 `realtime-and-pinned.spec.ts`）。
8. **搜索框聚焦态核查**：基于当前构建产物触发键盘 `:focus-visible` 实测（`search-focus-check.png`），计算样式为 `outlineStyle: "none"`、单层 `border` + 柔和 `box-shadow` 聚焦环，**不存在双层实线外框问题**。

---

## 四、动态交互、截图与跨浏览器验证

### 4.1 动态交互结果
- **自定义头像上传链路**：`POST /api/v1/auth/avatar` 成功返回 `/api/v1/users/avatar/rlpetgyvs20j?v=e1a7e390046b`（256×256 WebP），全站头像正常呈现。
- **词级防灌水与冷却**：`沙发！！` 命中 `429 ANTI_FLOOD_TRIGGERED`，冷却期内再次回复返回 `429`。
- **置顶轮播**：首页 `pinned-carousel` 正常可见；`realtime-and-pinned.spec.ts` 在 `waitUntil: "load"` 且限定 `main` 作用域下通过。
- **SSE 实时新帖提醒**：发帖期间阅读滚动位置未发生跳动（`scrollUnchanged: true`）；初次独立抓拍脚本因文案正则未命中未抓到横幅，相关 SSE 实时行为已在 Playwright `realtime-and-pinned.spec.ts` 回归中全量通过。

### 4.2 全站实拍截图与主题一致性
- 截图目录（位于对话 Artifact 目录，不入 Git 仓库）：`C:/Users/17927/.gemini/antigravity/brain/42ac79a9-a6fb-48d7-b08a-58f680aea231/final_shots_v2/`
- 覆盖 **39 张 PNG**（1440px / 768px / 390px × 亮色 / 暗色），包含首页、版块、帖子详情与代码高亮、登录/注册/找回密码、管理员独立登录、公开个人主页、个人中心（有数据/空状态/积分）、账号设置（资料头像/登录设备/邮件偏好）、商家主页/入驻/管理、交易意向/详情、公开处罚公示、法律中心、帮助中心、退订异常、404、管理后台（概览/品牌与白名单/更新中心）。
- 全量校验结果：**`themeMismatches: 0`**（每张图 `light`/`dark` 文件名与 DOM `.dark` 类严格一致），**`overflowCount: 0`**（三端零横向溢出）。
- 双视角修复后已重新补拍并目视复核 8 张受影响截图：`01`、`02`、`05`、`15`、`20`、`27`、`31`、`34`（均 `themeMismatches: 0`、`overflowCount: 0`）。
- 控制台错误：全量抓拍仅记录 1 条预期的 `404 (Not Found)`（来自主动访问 `/t/notfound0000`）。

### 4.3 多浏览器兼容性实测
| 浏览器 | 测试路由 | 结果 | 备注 |
| :--- | :--- | :--- | :--- |
| **Chromium** | `/`、`/t/<id>`、`/ruling`、`/legal/terms-of-service` | **通过** | 0 运行时错误，4 路由零横向溢出，`h1` 可见 |
| **WebKit** | `/`、`/t/<id>`、`/ruling`、`/legal/terms-of-service` | **通过** | 0 运行时错误，4 路由零横向溢出，`h1` 可见 |
| **Firefox** | `/`、`/t/<id>`、`/ruling`、`/legal/terms-of-service` | **未通过（待复核）** | 初跑出现瞬态 `Execution context was destroyed, most likely because of a navigation.`；改用 `waitUntil: "load"` 复测在 10 秒内等待 `locator('h1, main')` 可见超时（未修改源码，需后续独立排查无头 Firefox 渲染耗时或兼容性） |

---

## 五、最终冻结代码工程质量验证

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| Docker 编排校验 | `docker compose config --quiet` | 通过（exit 0） |
| 国际化键检查 | `pnpm i18n:check` | 通过（`zh-CN: 48`、`en: 46`、`fallback: 2`） |
| TypeScript 类型检查 | `pnpm typecheck` | 通过（0 错误） |
| ESLint 与模块边界 | `pnpm lint` | 通过（0 错误，0 警告） |
| 单元测试 | `pnpm test:unit` | **通过（20/20 文件，73/73 用例）** |
| 生产构建 | `pnpm build` | 通过（含 `/api/v1/auth/avatar` 与 `/api/v1/users/avatar/[publicId]`） |
| 全量测试（隔离 PG17 + Redis7） | `pnpm test` | 首跑 **101/102 文件（205/206 用例）**；唯一失败 `tests/integration/v2-t04-legal-documents.integration.test.ts` 立即单独重跑 **1/1 通过（1.5s）** |
| Playwright 端到端测试 | `pnpm exec playwright test` | **通过（19/19 用例，1.3m）** |

> 说明：仅 `tests/e2e/ui-remediation.spec.ts` 与 `tests/e2e/realtime-and-pinned.spec.ts` 在上述 `pnpm test` 后同步更新了断言（属于 Playwright 规格，不参与 Vitest 执行）；`src/` 源码自 `typecheck` / `lint` / `test:unit` / `build` / `pnpm test` 后未再变更。

---

## 六、本地 Staging 备份核查与未完成事项

- **本地备份目录**：`D:\Backups\hellopit-staging-20261217\`
- **完整性核查**：对照 `SHA256SUMS.txt` 实算校验，全部 **6/6** 个备份文件返回 `MATCH`。
- **尚未完成事项**：备份文件归档上传至独立 R2 存储桶 **`final-archive/` 尚未完成**（依据本轮约束，未擅自重连旧 Staging 服务器 `104.156.252.253`）。

---

## 七、正式发布前剩余配置与法务门禁

1. **法律政策终审**：8 份政策文档仍处于 `0.9.0-draft` 草案状态，上线前须填妥 [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md) 的 14 项待确认项（L-01 至 L-14）并经执业律师审核定稿后发布正式版本。
2. **正式品牌资产**：Logo、Favicon 与正式品牌主色未在本轮硬编码，上线后由管理员通过后台品牌设置上传配置。
3. **生产环境变量与外部服务**：高熵随机密钥（`POSTGRES_PASSWORD`、`MERCHANT_IDENTITY_HMAC_KEY_V1`、`MERCHANT_EVIDENCE_ENCRYPTION_KEY`）、生产 Cloudflare Turnstile、GitHub/Google OAuth、SMTP 与中央邮箱域名白名单、HelloPit 独立 R2 三桶（媒体、敏件、灾备）、Caddy SSE/HSTS 安全头及 Ed25519 在线更新验签公钥。
4. **Firefox 无头超时复查**：上线前建议在本地或 CI 中单独复测 Firefox 渲染与控制台日志，确认是无头环境超时还是兼容性问题。
5. **Staging 归档与资源回收**：完成 `final-archive/` 异地归档后回收临时测试主机并轮换测试凭据。
