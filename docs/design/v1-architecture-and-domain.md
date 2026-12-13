# HelloPit V1 架构与领域设计总览

本文档汇总 HelloPit V1 已确认的产品边界、领域模型、安全基线、一致性约束、系统架构与测试策略。领域术语规范见 [GLOSSARY.md](../../GLOSSARY.md)，重大权衡记录见 [docs/adr/](../adr/)，权威基线 Spec 见 GitHub Issue `#1`。

> **项目背景与基线说明**：原 ByteMoot 项目已正式废止，HelloPit 作为全新独立系统重新设计与开发，未来规划旧站（ByteMoot）至新站（HelloPit）的 301 重定向。本文档记录的是 **V1 产品边界与架构基线**；已批准的 V1 可配置初始参数与暂缓锁定的专项参数见第 8 节。

---

## 1. 产品定位与 V1 边界

- **核心定位**：融合 V2EX 克制秩序感与 NodeSeek 现代高互动性的技术社区 + 轻量交易市场。
- **V1 纳入范围**：技术/极客讨论、顶层 **Tab** + 单一 **Node** 归档、线性楼层与 **Append**、轻量 **Trade Topic**（出售/求购/服务/优惠）、正向声望与签到、个人 **Ignore**（忽略单个 **Topic**）、更换绑定邮箱、基于 Outbox 与 SSE 的轻量实时提醒（含同对象 **Upvote** 聚合通知）、PostgreSQL 站内搜索、图片上传、三层角色治理与审计。
- **V1 明确排除**：站内支付/余额充值/资金托管与担保交易（[ADR-0003](../adr/0003-lightweight-trade-without-escrow-or-payments.md)）、站内私信 DM（[ADR-0004](../adr/0004-trade-topic-as-extended-topic-without-dm.md)）、**完整的 Member 屏蔽机制（暂不纳入 V1）**、自由用户 Tag、多级嵌套楼中楼、公开点踩、自由多 Emoji 反应、非图片任意附件上传、多语言 i18n 路由与翻译字典、ByteMoot 数据导入。

---

## 2. 核心领域规则与 P0 一致性不变量

以下规则全局强制一致，任何模块与接口不得违背：

### 2.1 强制邮箱验证、换绑邮箱与未验证账户访问规则（[ADR-0007](../adr/0007-stateful-sessions-and-mandatory-email-verification.md)）
- 支持「邮箱密码（Argon2id）」与「GitHub OAuth」双轨登录，采用服务端有状态 Session（PostgreSQL 持久化 + Redis 缓存 + `HttpOnly; SameSite=Lax; Secure` Cookie）。
- **未登录访客**：可浏览公开首页、**Node**、**Topic** 与公开搜索结果，确保正常阅读与搜索引擎收录。
- **已注册但未验证邮箱账户**：
  - 允许浏览公开首页、**Node**、**Topic** 与搜索结果，但**严格按匿名访客权限展示**，不得阻断公开页访问，也不得影响 SEO。
  - **严禁**进入正常个人账户中心、读取私有数据、修改个人资料，或发布 **Topic** / **Reply**、执行 **Upvote** / **Bookmark** / **Watch** / **Ignore** 等任何需要 **Member** 身份的操作。
  - 所有需要 **Member** 权限的 `/api/v1/*` 接口统一返回 `403 EMAIL_NOT_VERIFIED`。
  - 验证页面提供「重新发送验证邮件」与「退出登录」功能。
- **GitHub OAuth 激活条件**：仅在能够确认其邮箱已验证时允许直接激活账户；否则进入相同的未验证限制流程。
- **正式激活**：邮箱验证成功后激活为正式 **Member**，默认从 **TL0** 起步。
- **更换绑定邮箱**：V1 支持已激活 **Member** 更换绑定邮箱；必须先经过身份重新验证（如当前密码或近期强认证）及新邮箱验证，**新邮箱验证成功后才正式替换旧邮箱**，变更过程中账户保持可用且不得失去登录能力。

### 2.2 TL0–TL7 八级信任体系（Q16 / Q18）
- **Trust Level** 覆盖 **TL0–TL7** 共八级，依据注册时间、有效活跃天数、**Credit**、内容贡献与违规记录由 Worker 定时自动评估。
- 允许 **Admin** 手动调整指定 **Member** 的 **Trust Level**（如冷启动种子用户赋权），且操作强制写入 **Moderation Log**。
- 达到 **TL3 及以上** 解锁 **Trade Topic** 发布资格。各等级具体晋升/降级阈值与限流矩阵留待专项设计（见第 8.3 节）。

### 2.3 Topic / Reply 编辑、撤回与违规隐藏规则（[ADR-0002](../adr/0002-linear-replies-and-locked-append-model.md)、[ADR-0005](../adr/0005-soft-delete-placeholders-for-stable-floor-numbers.md)）
- **Topic**：发布后仅在可配置编辑窗口内（V1 初始配置：10 分钟）、且**尚无任何 Reply** 时允许作者编辑或撤回；撤回不得物理删除历史引用，须保留必要占位与历史记录。
- **Reply**：发布后仅在**自身可配置编辑窗口内**（V1 初始配置：10 分钟）允许作者编辑或撤回，**不受后续楼层是否产生影响**；撤回必须采用软删除占位，永久保留楼层编号，禁止重新分配楼层号。
- **窗口结束后**：作者不得自行删除或无痕修改原文，仅能通过不可变 **Append**（V1 初始配置：单对象最多 10 条、单条最多 2,000 字符）追加补充，或申请 **Moderator** 处理。
- **违规 Topic 隐藏规则**：
  - 被 **Moderator** 隐藏的 **Topic** 对普通访客及无权用户返回 `404`，并从公开列表、搜索索引及 Sitemap 中移除。
  - 作者和有权限的管理人员（授权 **Moderator** / **Admin**）可以查看相应的管理状态。
  - **`Disputed` 状态的 Trade Topic 不适用普通隐藏规则**，必须继续保留公开警示页面。
- **合规例外**：涉及个人隐私、违法内容及必须清除的信息，允许执行合规脱敏或物理清除（与普通隐藏区分处理，见第 4.2 节）。

### 2.4 Trade Topic 五态状态机与保护规则（[ADR-0004](../adr/0004-trade-topic-as-extended-topic-without-dm.md)）
- **标准状态**：`Active`（进行中）、`Completed`（已成交）、`Closed`（已关闭）、`Expired`（已过期）、`Disputed`（争议冻结）。
- **状态转换规则**：

| 当前状态 | 允许转换至 | 执行角色 | 附加约束 |
| --- | --- | --- | --- |
| `Active` | `Completed` / `Closed` | 作者 | 不触发顶帖 |
| `Active` | `Expired` | 系统（Worker 定时扫描） | 超过可配置无新 **Reply** 期限（V1 初始配置：30 天）自动流转 |
| `Active` | `Disputed` | **Moderator** / **Admin** | 自动锁定 **Reply**，保留公开争议警示页面 |
| `Completed` | `Active` | 作者 | 重新激活，不触发顶帖 |
| `Closed` | `Active` | 作者 | 重新激活，不触发顶帖 |
| `Expired` | `Active` | 作者 | 重新激活，不触发顶帖 |
| `Disputed` | `Active` / `Closed` / `Completed` 等适当状态 | **仅 Moderator / Admin** | 作者不可解冻或修改状态；依据审核结果恢复 |

- **强约束**：
  - 所有状态变化必须记录操作者、原状态、目标状态、原因与时间戳。
  - 交易状态变更与重新激活**一律不触发顶帖**。
  - 交易状态与普通 **Topic** 锁定机制明确区分；`Disputed` 期间自动锁定 **Reply** 并在页面展示争议警示，且不适用普通隐藏 404 规则。
  - 出售类默认要求明盘或标注“面议”（初始支持币种：`CNY`、`USD`、`HKD`、`EUR`、`JPY`），且不允许作者主动关闭 **Reply**。
  - 外部联系方式默认**仅已登录激活 Member 可见**，作者可进一步收紧至 **TL1+ 可见**。
  - **节点移动保护**：普通 **Topic** 移入交易类 **Node** 不得自动转换为 **Trade Topic**（须显式转换并完成 **TL3+** 权限检查及交易元数据校验）；**Trade Topic** 不得因普通 **Node** 移动操作丢失交易元数据。

### 2.5 账号注销、邮箱释放与永久封禁边界
- **账号注销**：注销账户后匿名化作者展示身份，保留必要历史讨论正文以维持上下文连贯；**允许注销账户使用过的邮箱重新注册新账户，但必须重新完成邮箱验证，新账户从 `TL0` 起步**（不继承原账号声望或信任等级）；**原用户名永久保留，不允许其他用户重新注册或冒用**（并维持历史 `@提及` / 主页路径一致）。
- **永久封禁**：永久封禁账号立即吊销全部活跃 Session，保留必要治理记录与封禁标识，同时在法律或隐私数据删除要求下执行合规脱敏或物理清除。

---

## 3. 讨论、排序、互动与声望规则

- **线性楼层与分页锚点**：**Reply** 按 `#1`、`#2`… 线性编号，支持 `@提及` 与 `#楼层` SPA 浮层预览；长 **Topic** 必须支持稳定分页与跨页楼层锚点定位（`/t/<publicId>#reply-<floor>` 直接解析所在页并定位至目标楼层）。
- **排序与防刷**：默认按最后有效 **Reply** 时间排序（Active），支持切换「最新活跃 / 最新发布 / 热门」；支持 **Moderator** 标记 **Sink**；限时编辑、添加 **Append** 与交易状态变更均不顶帖；同一用户连续自顶受冷却限制。
- **个人偏好与正向互动**：
  - 提供 **Upvote**、**Bookmark**、**Watch**、每日签到与个人 **Ignore**（忽略单个 **Topic**）；无公开点踩、无自由多 Emoji，**完整 Member 屏蔽机制暂不纳入 V1**。
  - 被 **Member** 执行 **Ignore** 的 **Topic** 不再出现在该用户的常规信息流中，可随时取消忽略；不影响全站排序或其他成员浏览。
- **Upvote 聚合通知**：同一个 **Topic** 或 **Reply** 收到多次 **Upvote** 时，通知采用聚合机制，避免逐条通知造成信息轰炸。
- **Credit Ledger**：追加式不可变流水账；禁止自赞；撤销 **Upvote** 写入冲正流水；设置每日积分获取上限与短期互赞防护；**TL0** 成员发出的 **Upvote** 仅计赞同数、不产生 **Credit**。

---

## 4. 安全与合规基线（P0）

### 4.1 Markdown 与图片上传安全
- **Markdown**：严禁任意原始 HTML；严格实施 URL 协议白名单（仅允许 `http:`、`https:`、`mailto:` 及站内相对路径），拒绝 `javascript:`、`data:`、`vbscript:` 等危险协议；所有外部链接附加 `rel="noopener noreferrer ugc nofollow"`。
- **图片上传**：
  - 服务端通过文件魔数（Magic Bytes）与实际图像解码结果识别真实文件类型，不信任文件扩展名与客户端 MIME。
  - **V1 严禁 SVG 上传**。
  - 所有上传图片经服务端重新编码，强制剥离 EXIF / GPS 元数据。
  - 强制限制文件体积、最大像素尺寸（防解压炸弹）与用户上传频率。
  - 图片访问域名与主站隔离 Origin；保持 S3 兼容对象存储适配器抽象，不提前锁定具体云厂商。

### 4.2 认证、OAuth、隐私与缓存安全
- **CSRF 与 HTTP 方法纪律**：所有 `/api/v1/*` 写接口实施 CSRF 防护，校验 `Origin` / `Referer` 与 `Content-Type: application/json`；严禁 GET 请求产生任何状态变更（含邮箱验证链接确认、换绑确认与登出）。
- **GitHub OAuth 安全**：使用 `State`、`PKCE` 等安全机制；**禁止通过未经验证的邮箱自动合并或接管已有账户**；OAuth 绑定、解绑及邮箱换绑必须经已认证身份校验，且强制阻止用户失去全部可用登录方式导致锁号。
- **凭据与限流防护**：邮箱验证、换绑邮箱与密码重置 Token 均为一次性使用、短有效期，数据库仅保存 Token 哈希；对登录失败、验证邮件重发、换绑与密码重置实施限流和重发冷却；登录失败与找回密码返回模糊错误提示，避免泄露邮箱是否存在。
- **全链路权限校验与防缓存串号**：SSR、RSC Payload、REST API、页面预取与搜索结果必须统一执行服务端权限校验；**Trade Topic** 联系方式与被隐藏 **Topic** 严禁进入公开搜索索引或 Sitemap；登录态及私有数据响应必须携带禁止公共缓存头（如 `Cache-Control: private, no-store`），严禁 CDN 或反向代理公共缓存。
- **普通隐藏 vs 法定隐私清除边界**：普通违规隐藏保留受限原文与管理状态供作者与授权管理人员查看，对普通访客及无权用户返回 `404`；涉及个人隐私、敏感信息或法定删除要求时，执行不可逆正文脱敏或物理清除，同时保留楼层占位与不含敏感原文的 **Moderation Log** 审计元数据。

---

## 5. 全栈 Modular Monolith 架构与 P1 工程规格

- **技术底座**：Next.js App Router + TypeScript + PostgreSQL + Drizzle ORM + Redis，Docker 容器化自托管，不绑定 Serverless（[ADR-0001](../adr/0001-modular-monolith-self-hosted-docker.md)）。
- **双进程运行形态**：同仓库、同 Docker 镜像运行 **Web 进程**（SSR / Server Components + `/api/v1/*` + SSE）与 **Worker 进程**（Redis 队列消费与定时任务）。
- **八大垂直业务模块（[ADR-0006](../adr/0006-modular-monolith-boundaries-and-api-layering.md)）**：

| 模块 | 职责边界 |
| --- | --- |
| `identity` | 账号注册、邮箱验证门禁、更换绑定邮箱（双阶段验证不失登录态）、Argon2id/GitHub OAuth（含 State/PKCE）、有状态 Session、资料、用户名格式（3–20 位 ASCII 字母/数字/下划线）及 180 天冷却、历史别名重定向、注销邮箱释放与原用户名永久保留、封禁状态 |
| `taxonomy` | **Tab**、**Node**、节点交易属性开关与 **Moderator** 授权映射 |
| `discussion` | 12 位 Base36 公开 ID 碰撞重试、**Topic**、TradeMeta 五态状态机、原子楼层 **Reply**、**Append**（10 条 / 2,000 字符）、10 分钟编辑/撤回窗口、排序、**Sink**、隐藏状态可见性判定（无权 404、作者与授权管理员可见、`Disputed` 除外）与跨页锚点 |
| `engagement` | **Upvote**、**Bookmark**、**Watch**、个人 **Ignore**（忽略单个 **Topic**）、每日签到、追加式 **Credit Ledger**、幂等防刷与 **TL0–TL7** 自动评估 |
| `notification` | 持久化通知、同对象 **Upvote** 通知聚合、Outbox 可靠投递、已读管理、SSE 长连接流（支持断线重连补齐）与 Redis Pub/Sub 瞬时扇出 |
| `moderation` | 举报队列、节点级/全站 **Moderator** 边界控制、通过 `discussion` 公开 Service 触发 **Topic** 隐藏与 `Disputed` 冻结、隐藏与法定清除区分、**Moderation Log**、邀请制与全局开关 |
| `media` | Magic Bytes 校验、禁 SVG、重编码去 EXIF、限流与 S3 兼容对象存储适配器 |
| `search` | 抽象搜索接口与 PostgreSQL 全文检索实现（严格排除私密联系方式、隐藏 **Topic** 与脱敏内容，分词扩展解耦） |

- **P1 工程硬规格与模块边界检查**：
  1. **模块依赖静态守卫**：在 CI 中配置自动化静态依赖边界检查，严禁任何模块直接访问或写入其他模块内部数据表。新增的 **Ignore**（归属 `engagement`，列表过滤经受控读模型或公开查询接口按用户过滤）、**更换绑定邮箱 / 注销邮箱释放 / 原用户名永久保留**（全部收敛在 `identity` 内部）、**违规 Topic 隐藏**（`moderation` 校验权限并写 `Moderation Log`，通过 `discussion` 公开 Service 变更可见性并经 Outbox 同步移除 `search` 索引）均严格遵守模块所有权边界。
  2. **原子楼层计数器**：PostgreSQL 使用 **Topic** 行级原子楼层计数器（`max_floor`）配合 `(topic_id, floor)` 唯一约束分配楼层号，**严禁使用 `MAX(floor) + 1`**。
  3. **并发安全与幂等**：**Credit Ledger**、每日签到、**Upvote**（含冲正）、**Ignore** 切换、邀请码核销、12 位 Base36 公开 ID 碰撞重试与 Worker 任务必须具备数据库约束/幂等键保障。
  4. **Outbox 与 SSE 可靠性**：**Redis Pub/Sub 严禁作为持久事件存储**；通知与跨模块关键事件经数据库持久化 / Outbox 可靠投递，Redis Pub/Sub 仅做瞬时扇出；SSE 仅推送通知角标与“有 N 条新回复，点击加载”提示条（不自动插入楼层），支持心跳保活、断线重连与通过接口补齐遗漏通知，并限定仅已激活登录 **Member** 建立个人通知 SSE（生产启用 HTTP/2 并考虑多标签页连接复用）。
  5. **读路径防 N+1**：首页、**Node** 页（含个人 **Ignore** 过滤与隐藏状态过滤）及搜索列表严禁循环跨模块查库，统一采用受控批量查询与轻量读模型/反范式冗余计数。
  6. **治理权限边界**：节点级 **Moderator** 仅可在授权 **Node** 范围内操作，且严禁处置 **Admin** 或其他 **Moderator**。
  7. **Worker 可靠性与优雅停机**：Redis 队列任务支持失败退避重试、死信观测、重复任务幂等识别与 SIGTERM 优雅停机。
  8. **Docker 运维基线**：提供健康检查端点（检测 PostgreSQL 与 Redis 连通性）、结构化日志（含请求追踪标识）、Web 与 Worker 优雅停机，以及数据库 Migration 启动并发锁控制（避免多副本同时迁移竞争）。

---

## 6. URL、SEO 与前端交互基线

- **永久 URL 与公开 ID（[ADR-0006](../adr/0006-modular-monolith-boundaries-and-api-layering.md)）**：对外公开 ID 采用 12 位 Base36（与内部数据库主键分离，唯一约束 + 碰撞重试）；规范路径覆盖 `/t/<publicId>#reply-<floor>`、`/n/<slug>`、`/?tab=<slug>`、`/u/<username>`；用户名变更保留历史别名或重定向，且注销后原用户名永久保留禁止他人抢注。
- **V1 界面语言**：统一采用**简体中文**，不引入多语言 i18n 路由与翻译字典体系；界面文案集中管理以便未来扩展。
- **布局与交互**：桌面端紧凑两栏布局 + 移动端响应式适配 + 亮色/暗黑模式 + 基础键盘快捷键（`/`、`j/k`、`r`）；可插拔邮件适配器同时支持标准 SMTP 与 HTTP 发信服务。

---

## 7. 测试基线（与 GitHub Issue #1 同步）

- **测试原则**：只测试外部行为与领域不变量，不测内部实现；核心 PostgreSQL、Redis 与八大模块坚持真实集成测试不做 Mock；CI 使用隔离的临时 PostgreSQL 与 Redis 实例，**严禁连接生产环境**。
- **测试分层**：
  1. **应用边界主集成测试**：真连测试 PostgreSQL + Redis，覆盖八大模块核心规则，含：未验证账户访客浏览与 `403 EMAIL_NOT_VERIFIED`、更换绑定邮箱双阶段不失登录态、注销邮箱重注册 `TL0` + 原用户名永久占位、12 位 Base36 公开 ID 碰撞重试、个人 **Ignore** 过滤与取消、违规 **Topic** 隐藏无权 404/作者与授权管理员可见/移除搜索与 Sitemap/`Disputed` 例外、同对象 **Upvote** 聚合通知、并发回复原子楼层号与软删除占位、**Trade Topic** 五态状态机及节点移动保护、**Credit Ledger** 防刷与 `TL0` 不产分、安全负向回归（XSS/CSRF/OAuth/隐私零泄露/越权/封禁即时失效）。
  2. **真实 Next.js HTTP 集成测试**：针对真实启动的 Next.js 运行时发起 HTTP 请求，验证 Cookie、Session、Middleware、SSR（含匿名与未验证降级视图、隐藏 **Topic** 404 状态码与 Sitemap 排除）及真实 SSE 推送链路。
  3. **Worker 队列可靠性测试**：在真实 Redis 队列下验证任务执行、队列消费、失败重试、重复投递幂等性与优雅停机。
  4. **少量浏览器 E2E 冒烟**：验证 SSR + SPA 软导航、`#楼层` 浮层预览与跨页锚点定位、SSE 点击加载不跳动、亮暗主题与快捷键。
  5. **CI 静态架构守卫**：自动化检查模块间依赖边界，阻断跨模块访问内部表。
- **五个独立外部 Adapter 接缝（测试注入 Fake）**：Mail Adapter、Object Storage Adapter、GitHub OAuth Adapter（独立）、Turnstile Adapter（独立）、Clock（时钟）。

---

## 8. 核心验收标准与配置参数清单

### 8.1 V1 核心验收门禁（高阶 DoD）
- 未验证邮箱账户可正常浏览公开页，调用任意 **Member** 写接口返回 `403 EMAIL_NOT_VERIFIED`，验证激活后自动进入 `TL0`。
- 更换绑定邮箱经身份重验证与新邮箱验证后才替换旧邮箱，过程中旧会话/新登录不失效；注销账户后原邮箱可重注册验证并从 `TL0` 起步，原用户名不可被任何新用户注册或冒用。
- **Member** 执行 **Ignore** 后该 **Topic** 不再出现在其常规信息流，取消忽略后恢复，且不影响他人视图与全站排序；未纳入完整的 **Member** 屏蔽。
- 被 **Moderator** 隐藏的 **Topic** 对普通访客与无权用户返回 `404`，且不在公开列表、搜索索引与 Sitemap 中出现；作者与有权限的管理人员可查看管理状态；`Disputed` 状态的 **Trade Topic** 继续保留公开警示页。
- `TL2` 发布 **Trade Topic** 返回 `403`；`TL3+` 可正常发布，未登录与未验证视图的 SSR HTML、RSC Payload、REST 响应、预取与搜索均不泄露外部联系方式。
- 并发向同一 **Topic** 发送多条 **Reply** 时楼层号连续无重；10 分钟窗口内撤回保留占位且后续楼层号不漂移；窗口结束后编辑/撤回被拒，仅可 **Append**（最多 10 条、单条最多 2,000 字符）。
- 同一 **Topic** / **Reply** 的多次 **Upvote** 通知按对象聚合展示；四类安全基线、Worker 重试/幂等与 CI 模块边界静态守卫全部通过。

### 8.2 已批准的 V1 可配置初始默认参数
以下参数为本次确认采纳的 V1 初始默认值，架构上均保留通过系统配置动态调整的能力：

| 参数项 | V1 初始默认配置 | 备注 |
| --- | --- | --- |
| 公开 ID 格式 | 12 位 Base36 | 数据库唯一约束并处理碰撞重试 |
| 用户名字符集与长度 | 3–20 位 ASCII 字母、数字及下划线 | 注销后原用户名永久保留 |
| 用户名修改冷却期 | 180 天 | 改名保留历史别名或重定向 |
| Topic / Reply 编辑与撤回窗口 | 10 分钟 | Topic 另须满足尚无 Reply |
| 单对象 Append 条数上限 | 最多 10 条 | 超窗补充专用 |
| 单条 Append 字符上限 | 最多 2,000 字符 | — |
| Trade Topic 自动过期期限 | 30 天无新 **Reply** | 自动流转为 `Expired` |
| Trade Topic 初始支持币种 | `CNY`、`USD`、`HKD`、`EUR`、`JPY` | 同时支持“面议” |

### 8.3 暂缓锁定的待专项设计事项
以下内容明确保留为待专项设计参数，**尚未锁定最终数值或具体选型**，不得擅自写入硬编码业务规则：

1. **TL0–TL7 各等级具体晋升、降级阈值及限流矩阵**。
2. **Credit 签到、Upvote 的具体积分值及每日上限**。
3. **初始 Tab / Node 清单**。
4. **邮件、对象存储及中文搜索扩展的最终服务商选型**（以及旧站 ByteMoot → HelloPit 的 301 重定向映射表）。
