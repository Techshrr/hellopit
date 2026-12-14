# HelloPit V2 工程交付方案、差距盘点与 Q1–Q17 追踪矩阵

> **文档目的**：对照 HelloPit V1 实际代码库与 Q1–Q17 全部产品决策，输出复用与增量迁移盘点、测试策略、重评估的 V2 Milestones/任务拆分、旧 GitHub 草案处置建议与 100% 决策覆盖追踪。  
> **执行纪律**：本文中的任务拆分与旧 Issue 处置方案属于待授权提案；未获正式批准前，暂不合并 PR `#43`、不改动 Epic `#24` / Issues `#25–#42`、不开始编写 V2 业务代码。  
> **法务正文免责**：本交付方案与配套法律规格仅覆盖工程架构与流程契约，正式法律条款文本与各国合规保留天数须由专业执业法务另行审定配置。

---

## 1. V1 既有能力盘点：复用 vs 增量迁移

| V1 既有组件 / 表 | 当前真实状态 | V2 复用方式与增量改造点 |
| :--- | :--- | :--- |
| `src/shared/db/schema.ts` & `system-configs.ts` | 29 张表、`system_configs` 键值表、Advisory Lock 迁移器 | 直接复用迁移框架与系统配置基座；增量引入 V2 迁移 SQL，**零破坏性删改既有列** |
| `src/shared/outbox/` & `src/worker/` | PostgreSQL `outbox_events` 事务投递 + BullMQ Worker + SIGTERM 优雅停机 | 直接复用 Outbox 引擎与定时/队列框架，新增 V2 过期扫描、双盲评公开、异步隐私导出与合规邮件投递任务 |
| `src/shared/adapters/mail.ts` | `FakeMailAdapter`、`HttpMailAdapter`、`SmtpMailAdapter`（当前仅 `text/plain`，无 `Date`/CRLF 过滤） | **必须增量改造**：`MailMessage` 增安全头 `headers`，`SmtpMailAdapter` 补齐原生 MIME `multipart/alternative`（HTML+纯文本双格式）、`Date`/`Message-ID`/`EHLO` 配置与防 CRLF 头部注入 |
| `src/modules/identity/schema.ts` (`accounts`, `sessions`) | Argon2id、GitHub OAuth、有状态 PG+Redis Session、`TL0–TL7`、手动 TL 覆盖 | `accounts` 新增 `locale`（默认 `'zh-CN'`）、`time_zone`、居住地区（**不加冗余域名状态列**）；新增全站中央 `email_domain_allowlist` 唯一事实源服务与表；认证邮件改走 `EmailDispatchPort` |
| `src/modules/discussion/schema.ts` (`topics`, `trade_details`) | `Trade Topic` 五态、`max_floor` 原子计数器、10 分钟锁定与 `Append` | `topics` 增量增可空 `author_party_type` / `merchant_id`（无跨模块外键）+ 商家授权接管原帖状态与独立商家频控 + 供 `marketplace` 调用的固定锁序协调契约；`trade_details` 保留 V1 五态 |
| `src/modules/moderation/schema.ts` (`reports`, `moderation_logs`) | 不可篡改 `moderation_logs`、节点级 `node_moderators`、`purge_tombstones` | 复用审计日志与举报内核；**统一扩宽 `reports` / `moderation_logs` / `purge_tombstones` 的 `target_type` 至 `varchar(32)`**，并在 `reports` 增举报人可见状态与关联上下文列 |
| `src/modules/notification/schema.ts` | 站内通知、SSE 流与断线游标补齐、同对象 Upvote 聚合 | 复用站内通知与 SSE；增量新增 `email_preferences`、`email_unsubscribe_tokens`、`email_unsubscribe_logs`、`email_suppressions`、`email_deliveries` 及集中式模板与内存直发/Worker 双路径引擎 |
| `src/modules/media/` & `search/` | Magic Bytes 校验、禁 SVG、重编码去 EXIF、PG 全文检索 | 复用公共图片处理；`search` 增量索引公开商家主页；敏件采用独立私有存储键与短时签名授权 |
| `src/shared/copy/zh-CN.ts` | 单一简体中文静态文案字典 | 升级为 `zh-CN` 基础词典 + `en` 可选词典 + 严格缺失回退 `zh-CN` 的集中 i18n 工具，加 CI 检查 |
| `eslint.config.mjs` | 8 模块跨模块静态边界规则 | 扩展至全部 **11 个模块**（新增 `merchant`、`marketplace`、`legal`） |

---

## 2. 测试与 CI 质量门禁增量要求

除继续坚持 V1「核心 PG/Redis/Worker/真实 Next.js HTTP/Playwright E2E 不做 Mock、外部 I/O 仅留精简 Adapter Fake、CI 严禁连生产」之外，V2 新增四类强测试门禁：
1. **i18n 与默认回退 CI 守卫**：构建与 CI 阶段自动化检查 `zh-CN` 词典完整性、未定义键、占位符参数一致、禁止出现未解析 Key、非默认语言（`en`）缺失键严格回退 `zh-CN`。
2. **11 模块 ESLint 静态守卫**：验证 `merchant`、`marketplace`、`legal` 之间及与 V1 8 模块间无跨模块内部导入或直读聚合 Schema。
3. **邮件模板与 RFC 8058 退订测试全覆盖（对应专项 9.10 全部 19 项）**：覆盖全量模板变量与 `zh-CN`/`en`/缺失回退、HTML 与 Text 双格式渲染、`SmtpMailAdapter` MIME 报文、`GET` 退订无副作用、`POST` RFC 8058 一键退订与页面确认、分类/全部可选退订、必要安全邮件不可关闭、幂等/重试/死信、发送前偏好+白名单双拦截、零隐私泄露及移动端邮件布局检验。
4. **全站中央邮箱域名白名单渗透与恢复测试**：覆盖全部 15 类邮箱触点、IDNA 标准化、大小写/尾点/子域名隔离、`notgmail.com`/`gmail.com.attacker.example` 反子串包含拦截、空白名单 Default Deny 拦截、管理员审计增删与秒级缓存失效、域名移出后存量账号温和锁定及换绑恢复、以及退订唯一例外。

---

## 3. 重评估的 HelloPit V2 工程 Milestones 与任务规划建议

遵循「每个任务按垂直切片独立验收、清晰 DAG 依赖无环、覆盖全部数据库迁移与自动化验收」原则，V2 总计规划为 **7 个 Milestones / 20 个核心开发切片（`V2-T01` – `V2-T20`）**，按 **6 个有序并行开发波次** 推进：
- **Wave 0**：`V2-T01`（工程底座、DAG ESLint 守卫、V1 表增量元数据扩宽/加列）
- **Wave 1**：`V2-T02`、`V2-T03`、`V2-T07`（并行：i18n 与时区币种 / 中央邮箱白名单 / 集中邮件模板与双路径投递，同步将 V1 认证邮件迁入集中目录）
- **Wave 2**：`V2-T04`、`V2-T05`、`V2-T08`（并行：8 份不可变法律文档与 `409` 重签边界 / 地区准入开关 / 偏好中心与 RFC 8058 + 退信抑制）
- **Wave 3**：`V2-T06`、`V2-T09`（并行：隐私请求含无登录入口及第三人过滤导出 / 商家主体建模含唯一 Owner 注销拦截与失联恢复）
- **Wave 4**：`V2-T10`、`V2-T11`（可适度并行：认证工作流+敏件加密存储+到期提醒 Worker / 商家主页+搜索+双轨发帖+企业接管原帖状态）
- **Wave 5**：`V2-T12`、`V2-T13` → `V2-T14` → `V2-T15`、`V2-T16`（交易意向与原子建单 → 交易五态与完成确认 → 联系方式/进度/无活动过期与暂停联动 → 交易异常举报 + 双盲评价自动公开 Worker）
- **Wave 6**：`V2-T17` → `V2-T18` → `V2-T19`、`V2-T20`（Admin Console → 全链路与安全渗透+V1 既有 49 Vitest 回归 → 真实浏览器 Playwright E2E+V1 5 E2E 回归 → 迁移回滚演练与上线门禁）

### 3.1 完整 20 切片工程明细表（`V2-T01` – `V2-T20`）

| 切片与归属 Milestone | 前置依赖 (`blocked_by`) | 核心交付物（API / 前端页面 / 权限 / 邮件） | 数据库迁移与并发契约 | 自动化测试、安全/E2E、V1 回归与部署回滚 |
| :--- | :--- | :--- | :--- | :--- |
| **`V2-T01`** (M1)<br>11 模块 DAG 底座与两阶段迁移器 | 无（V1 `main`） | 扩充 `eslint.config.mjs` 至 11 模块（含 `EmailDispatchPort` 与 DAG 守卫）；`shared` UTC/IANA 时区、ISO 4217 货币与新增错误码；**改造 `src/shared/db/migrate.ts` 为两阶段迁移器（阶段 A Drizzle 事务 + `lock_timeout`；阶段 B 非事务 autocommit `CONCURRENTLY`/`VALIDATE` + `INVALID` 索引自愈）** | Stage 1–4 迁移：`accounts` 增 `locale`/`time_zone`/`residence_country_code`；`topics` 增 `author_party_type`/`merchant_id`（`CHECK NOT VALID`+阶段 B 并发部分索引与 `VALIDATE`）；`reports`/`moderation_logs`/`purge_tombstones.target_type` 扩宽至 `varchar(32)`；新建 `drizzle_online_migrations` | ESLint 循环/越界单测；模拟中断遗留 `INVALID` 索引自愈测试；空库与含 V1 历史数据副本迁移与回滚前向兼容测试；**V1 全部 49 个 Vitest 绿灯回归** |
| **`V2-T02`** (M1)<br>无前缀多语种 i18n 引擎与切换 | `V2-T01` | `shared` `zh-CN` 基础词典 + `en` 可选词典（`zh-CN` 唯一缺失回退）；`PATCH /api/v1/auth/preferences`；页头语言/时区切换 UI；无前缀 SSR 语言协商与响应 Vary 缓存隔离 | 无新表（读写 `accounts.locale`/`time_zone`） | CI 词条校验脚本（缺 `zh-CN`/未定义 Key/坏占位符阻断）；HTTP 集成测试（Cookie/登录偏好优先级、缺失回退 `zh-CN`、不串缓存） |
| **`V2-T03`** (M1)<br>全站中央邮箱域名白名单与引导 CLI | `V2-T01` | `identity` 唯一事实源白名单服务（IDNA/去单点/小写/精确匹配/禁子串与 IP 字面量）；Admin 接口 `GET/POST/DELETE /api/v1/admin/email-allowlist*`（含 `409 ALLOWLIST_CANNOT_BE_EMPTIED`）与白名单后台 UI；**`bootstrap-allowlist` 首次受控初始化 CLI**；全 15 触点（含 OAuth 三路径与密码重置前置校验）及 `/api/health` 白名单就绪探针 | `email_domain_allowlist`、`email_domain_allowlist_audits`（防 `UPDATE`/`DELETE` 触发器；不加 `accounts` 冗余状态列） | 渗透与单测：`EMPTY_ALLOWLIST→DENY`、`notgmail.com`/`gmail.com.attacker.example`/尾点/IDNA 拦截、OAuth 建号/自救会话隔离、域移出禁发可选邮件与换绑重验、Admin 不可绕过、CLI 首次引导与防删空测试 |
| **`V2-T04`** (M2)<br>不可变法律文档与分级同意拦截 | `V2-T01`, `V2-T02` | `legal` 8 份版本文档只读发布；`GET /api/v1/legal/documents*`、`POST /api/v1/legal/acceptances`、`GET/POST /api/v1/admin/legal/*`；注册/商家入驻/交易节点确认 UI 与重大修订弹窗；`409 LEGAL_ACCEPTANCE_REQUIRED` 拦截与放行白名单 | `legal_documents`、`legal_document_versions`（`(document_id, version, locale)` 唯一+不可变触发器）、`legal_acceptances`、`consent_records` | 集成测试：已发布版本防原位修改、重大修订后阻塞发帖/交易写操作但**强制放行**公开浏览/登出/退订/隐私请求/账号注销 |
| **`V2-T05`** (M2)<br>ISO 3166-1 地区准入开关 | `V2-T01`, `V2-T02` | `legal` 四类地区字段模型；`GET /api/v1/legal/jurisdictions/check` 与 `GET/POST /api/v1/admin/jurisdictions`；地区声明 UI 与未配地区 `403 JURISDICTION_RESTRICTED` 拦截提示 | `jurisdiction_policies`（含分地区 `privacy_request_sla_days`、年龄门槛与开关） | 集成测试：未配置地区默认拒绝商家入驻、禁纯 IP 决定法律身份、多地区组合边界测试 |
| **`V2-T06`** (M2)<br>隐私请求、注销联动与安全导出 | `V2-T04`, `V2-T05`, `V2-T07` | 认证隐私中心（`/legal/privacy-requests`）+ **无法登录及失白名单用户的独立受控隐私请求入口**；`GET/POST /api/v1/legal/privacy-requests*`、`.../export`；Worker 异步脱敏导出；**闭合事项 A（个人注销不永久阻断存量交易/冻结会话/不改存量交易/低泄露对手方通知）与事项 B（安全会话下载优先+人工合规交付+绝不向白名单外自动发信）** | `privacy_requests`、`privacy_export_jobs`、`retention_rules` | Worker 与安全集成测试：导出包剔除第三方联系方式/审核内参/他人证照；未完结个人交易可注销且不篡改原交易；失白名单邮箱安全会话下载或人工交付且 0 外发越权 |
| **`V2-T07`** (M3)<br>集中邮件模板目录与双路径直发引擎 | `V2-T01`, `V2-T02`, `V2-T03` | `SmtpMailAdapter` 原生 MIME `multipart/alternative` + `Date`/`Message-ID`/`MAIL_EHLO_DOMAIN`/防 CRLF 注入/998 行长折叠；`notification` **全部 63 场景（62 唯一模板 ID）** `zh-CN` 整封回退渲染器；**将 V1 注册/改密/换绑硬编码邮件迁入路径 A 直发网关（Token 六要素：仅存哈希/禁入 Outbox/禁入日志与 Tracing）** | `email_deliveries`（含脱敏收件引用，禁存明文 Token） | 全 62 模板变量与 `zh-CN` 整封回退快照测试；SMTP 报文防 CRLF 注入与 998 行长检验；验证路径 A 失败重签发且明文 Token 零落 `outbox_events`/日志 |
| **`V2-T08`** (M3)<br>偏好中心、RFC 8058、退信抑制与 V1 社区邮件化 | `V2-T03`, `V2-T07` | 前端 `/settings/notifications/email` 偏好中心与 `/email/unsubscribe` 免登退订页；`GET/PUT /api/v1/notifications/email/preferences`、`GET/POST /api/v1/notifications/email/unsubscribe`；Worker 发货前三重复查（白名单/偏好/硬退信抑制）及拦截正常终止不重试；**将 V1 社区活动事件（`notification.reply_created`、`upvote_received`、`mention`、`watch`，对应场景 60–63）接入邮件投递管线并强制可退订** | `email_preferences`、`email_unsubscribe_tokens`（SHA-256 哈希）、`email_unsubscribe_logs`、`email_suppressions` | 覆盖专项 9.10 + 补充：`GET` 预取零改动、过期 Token 返 `400`、`mandatory` 不可关闭、被拦截邮件正常结束不进 `dead_letter`、硬退信与投诉抑制校验、场景 60–63 双格式邮件与退订拦截验证 |
| **`V2-T09`** (M4)<br>商家主体建模、HMAC 去重与注销拦截 | `V2-T01`, `V2-T04`, `V2-T05`, `V2-T07` | `merchant` 核心主体、个人 `1:1` 去重（**身份 HMAC 7 要素：NFKC 规范化/国家类型三元组/KMS Key 版本轮换/服务商稳定令牌 + `Suspended` 防换号**）、企业三层角色与团队管理 UI/API（`/merchants/new`、`/members`、`/ownership-transfer*`）、撤权即生效、Owner 原子转移降级、**企业唯一 `Owner` 自助注销拦截（`409`）与 Admin 最后 Owner 失联恢复 `owner-recovery`** | `merchants`、`individual_merchant_identities`、`merchant_memberships`（事务级兜底约束）、`merchant_status_history`（防篡改触发器） | PG 并发与安全测试：HMAC 多版本轮换去重、`Suspended` 自然人换号拦截、`Editor` 零交易权、撤权瞬时失效、转移后旧 Owner 越权拦截、唯一 Owner 自助拦截与法定兜底转接 |
| **`V2-T10`** (M4)<br>商家认证工作流、私有敏件与到期 Worker | `V2-T09` | `Draft→Submitted→UnderReview↔NeedsInformation→Verified/Rejected` 申请与审核流（`/api/v1/merchants/[publicId]/applications/*`、`.../evidence`、`.../withdraw` 及商家入驻页）；独立私有加密 S3 敏件隔离与审核查阅审计；**到期前提醒（场景 16）与到期转 `Expired`（场景 17）定时 Worker** | `merchant_applications`、`merchant_verification_cases`、`merchant_evidences` | 安全与 Worker 集成测试：敏件桶与 V1 公开媒体完全隔离、后台短时读取审计日志、到期提醒幂等防按天重复发、逾期原件物理清理验证 |
| **`V2-T11`** (M4)<br>商家公开主页、双轨发帖与企业接管原帖 | `V2-T10`, `V2-T06` | 公开商家主页（`/merchants/[slug]`）、`GET /api/v1/merchants/[slugOrPublicId]*`、精确事实核验徽章与 `search` 公开索引；扩展 `POST /api/v1/topics` 与发帖页支持 **`Verified Merchant` 双轨豁免 `TL0–TL2` 发 `Trade Topic`**、新商家/操作人发帖频控、**企业授权 `Owner`/`Trade Manager` 接管改状态与 `Append`** | 业务读写 `topics.author_party_type`/`merchant_id` 与公开商家搜索索引 | 集成测试：TL0 商家可发帖但 TL 不自动升高；`Suspended`/`Expired` 立即收商家发帖权；员工离职后企业接管原企业 `Trade Topic` 状态 |
| **`V2-T12`** (M5)<br>`Trade Intent` 独立聚合与并发原子建单 | `V2-T11`, `V2-T08` | 覆盖 `sell`/`service`/`buy`（禁 `deal`）、三元主体分离、4 层防自买自卖矩阵、主体验证防重 `Pending`、Topic 离 `Active` 联动 `ClosedByTopic`；`/trade-intents` 工作台与 `POST/GET /api/v1/trade-topics/[topicPublicId]/intents*`；**按全局固定锁序经 `discussion` 协调接口同事务原子建单**与多单二次确认 + Worker 意向超时 `Expired` 扫描 | `trade_intents`（部分唯一索引 + `transaction_id` 唯一）、`trade_intent_events`（防篡改触发器） | 高并发竞赛测试：并发接受仅成 1 单、接受与撤回/关帖/过期竞争 `40P01` 零死锁、企业多员工无法绕过主体唯一索引、4 层自买自卖拦截全覆盖 |
| **`V2-T13`** (M5)<br>`Trade Transaction` 五态核心与双方完成确认 | `V2-T12` | 建单即 `InProgress`、交易工作台 `/transactions/[publicId]`；`POST .../completion-claims*` 与 `.../cancel`；`CompletionPending` 双方完成声明/确认/撤回/退回（**禁同 `Actor Member` 双签**）、确认超时 Worker 自动退回 `InProgress`、`InProgress` 单方必填原因 `Cancelled`（`CompletionPending` 禁直跳取消） | `trade_transactions`（`numeric(20,8)`+`varchar(3)` 快照与核心索引）、`trade_transaction_events`、`trade_completion_claims`（单 `Pending` 部分唯一索引） | 并发与状态机测试：双端并发确认防双完成、同人双签必拒 `403`、`CompletionPending` 禁直接取消、超时退回不刷新 `last_meaningful_activity_at` |
| **`V2-T14`** (M5)<br>受控联系方式、进度、长期过期与 `Suspended` 联动 | `V2-T13` | `POST/DELETE .../contacts*` 单笔交易联系方式显式披露/撤回/终态隐藏；`POST .../progress-updates`（频控）；无活动定时 `Expired` Worker；**商家 `Expired`/`Withdrawn`/`Suspended`（含 `CompletionPending` 4 项防死锁）存量交易联动**与 Topic `Disputed` 警示（对应场景 32–42 邮件） | `trade_progress_updates`、`trade_contact_disclosures` | 集成与安全测试：`Editor` 永久禁看联系方式/进度、邮件正文与公开缓存零泄露、终态自动隐藏联系方式、`Suspended` 下商家锁定且对手方与超时 Worker 畅通不死锁 |
| **`V2-T15`** (M6)<br>交易异常举报（复用 `moderation`） | `V2-T14` | 交易全五态结构化异常举报；`POST /api/v1/transactions/[publicId]/reports` & `GET /api/v1/moderation/my-reports` 与举报进度页（严格屏蔽 `resolution_note` 与他人隐私）；Moderator/Admin 联动禁言/封禁/`Suspended`/公开贴警示（**不改交易状态、不重开 `Completed`**，场景 45–49） | 读写 `V2-T01` 扩宽后的 `reports`（含 `category`、`related_*`、`reporter_visible_status`） | 集成与权限测试：非参与方及 `Editor` 禁提交/查看交易举报、完成交易被举报不重开、举报人接口零泄露内部审核笔记 |
| **`V2-T16`** (M6)<br>双盲双向 `Trade Review` 与 `Merchant Reputation` | `V2-T14` | 仅限 `Completed` 交易在窗口期双向提交评价；`POST .../reviews` & `POST .../trade-reviews/[reviewPublicId]/reply` 与评价 UI；双盲同步公开 + **双盲超时自动公开定时 Worker**；提交不可改删；1 次回复；同对 `Trade Party` 防刷权重聚合 `Merchant Reputation`（场景 43–44） | `trade_reviews`（`(transaction_id, reviewer_party_type, reviewer_party_id)` 唯一+盲态索引）、`merchant_reputation_stats` | 集成测试：非 `Completed` 禁评价、未双提交且未过窗不可见、过窗 Worker 幂等公开、短期重复刷单降权与个人体验免责校验 |
| **`V2-T17`** (M7)<br>V2 统一 Admin 治理台与审计集成 | `V2-T03`, `V2-T04`, `V2-T05`, `V2-T06`, `V2-T10`, `V2-T15`, `V2-T16` | Admin Console（`/admin/*`）统一聚合：商家认证审核与失联 `Owner` 恢复、商家状态切换、地区开关、法律版本发布、隐私请求处置、中央邮箱白名单与防删空、交易异常举报及违规评价治理，全操作强审计 | 无新增业务表（写 `moderation_logs` 与各模块不可篡改审计表） | Admin 鉴权矩阵回归（Moderator 禁越权进 Admin 配置台、各高敏操作强制理由与重验证） |
| **`V2-T18`** (M7)<br>安全渗透矩阵、HTTP 全链路与 V1 回归 | `V2-T15`, `V2-T16`, `V2-T17` | 覆盖全站 15 邮箱触点、OAuth 三路径、RFC 8058、IDNA/CRLF 注入、邮件 Token 六要素、`Editor` 隔离、敏件与隐私导出过滤、交易并发与 11 模块边界的真实 Next.js HTTP 回归套件 | 测试环境隔离 PG/Redis 与 Fake 外部适配器验证 | V2 安全渗透套件 + **V1 全部 49 个 Vitest 集成/单元测试零跳过通过** + `eslint` / `typecheck` / `build` 零错误 |
| **`V2-T19`** (M7)<br>关键路径 Playwright 真实浏览器 E2E 回归 | `V2-T17`, `V2-T18` | 真实浏览器验收：双语切换（默认 `zh-CN` 回退）、商家入驻与 TL0 双轨发帖、意向建单→联系方式披露→完成确认→双盲评价、`/settings/notifications/email` 与 `/email/unsubscribe` 无副作用操作 | 本地完整 Compose / Next 服务进程端到端驱动 | V2 新增端到端 E2E + **V1 既有 5 个 Playwright E2E 核心社区回归用例全部通过** |
| **`V2-T20`** (M7)<br>两阶段迁移演练、引导配置与上线门禁 | `V2-T18`, `V2-T19` | 带 V1 历史数据副本执行 Stage 1–5 两阶段迁移 + 应用回滚前向兼容演练 + `bootstrap-allowlist` CLI 初始化验收；验证 Web + BullMQ Worker 健康检查、SIGTERM 优雅停机与 [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md) 上线总门禁 | 全量 `drizzle/*.sql` + 阶段 B `drizzle_online_migrations` 验证 | Docker 生产编排镜像构建 + 迁移/回滚演练报告 + `zh-CN` 词条/62 模板 CI 全绿 + 上线强阻断门禁检查单 |

### 3.2 全部 63 项邮件场景 → 开发任务与验收标准完整覆盖矩阵

> 结论核验：目录中 **63 项业务场景（#1–#63，对应 62 个集中唯一 `templateId`）** 全部具备明确的**模板与渲染开发切片**、**业务触发与投递切片**以及**安全/退订/集成验收标准**，零遗漏。

| 场景序号范围 | 模板 ID 范围与所属大类 | 投递路径与分类 | 模板开发与渲染切片 | 业务触发、路由与端到端验收切片 | 核心验收标准 |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **1–2** | `account.email_verification` *(注册验证 & 重发验证共用)* | 路径 A 直发 / `mandatory` | `V2-T07` | `V2-T07`（迁出 V1 硬编码）+ `V2-T03` + `V2-T18` | 明文 Token 不落 `outbox_events`/日志；V1 遗留硬编码全清零；受中央白名单 + 冷却保护；双语/整封回退 `zh-CN` + `multipart/alternative` |
| **3** | `account.password_reset` | 路径 A 直发 / `mandatory` | `V2-T07` | `V2-T07` + `V2-T03` + `V2-T18` | 先查白名单再查库防枚举；明文 Token 仅存内存；消费后全会撤销并原子防重放 |
| **4** | `account.password_changed` | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T07` + `V2-T08` + `V2-T18` | 密码变更同事务入 Outbox；Worker Pre-Send Gate 实查白名单与抑制；无法通过偏好关闭 |
| **5–7** | `account.email_change_confirm`、`account.email_change_alert`、`account.email_change_completed` | #5 路径 A / #6–7 路径 B / `mandatory` | `V2-T07` | `V2-T07`（迁出 V1 `lifecycle-service.ts`）+ `V2-T03` + `V2-T18` | 新旧邮箱双查白名单；#5 含 Token 走路径 A；#6 脱敏新邮箱展示告警旧邮箱；#7 完成后发信通知 |
| **8–9** | `account.oauth_github_bound`、`account.oauth_github_unbound` | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T07` + `V2-T03` + `V2-T18` | OAuth 绑定/解绑重认证后写 Outbox；仅发账户主邮箱且严禁向 `provider_email` 发信 |
| **10** | `account.deletion_or_privacy_completed` | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T06` + `V2-T18` | 自助注销事务前抓取白名单邮箱快照并在投递后清除；无个人交易阻止且零敏感泄露 |
| **11–19** | `merchant.application_submitted` … `merchant.suspended`（商家认证与经营态 9 项） | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T09`, `V2-T10`, `V2-T17`, `V2-T18` | 到期前提醒 #16（幂等键防按天重发）与到期通知 #17 由 `V2-T10` Worker 触发；#15/#19 不附任何敏感证件原文 |
| **20–25** | `merchant.member_invited` … `merchant.ownership_transfer_completed`（企业团队与所有权 6 项） | #20,#24 路径 A / 其余路径 B / `mandatory` | `V2-T07` | `V2-T09`, `V2-T17`, `V2-T18` | 受邀/新 Owner 邮箱强校验白名单；#20/#24 含 Token 走路径 A 禁入 Outbox；#23 撤权通知不含未授权交易细节 |
| **26–31** | `trade.intent_received` … `trade.intent_closed_by_topic`（交易意向 6 项） | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T12`, `V2-T14`, `V2-T18` | `trade.intent_received` 仅投递当前有效 `Owner`/`Trade Manager`（**彻底排除 `Editor`**）；#30 过期 Worker 幂等防重 |
| **32** | `trade.progress_updated` | 路径 B Outbox / **`trade_updates` (可退订)** | `V2-T07`, `V2-T08` | `V2-T14`, `V2-T08`, `V2-T18` | **正文中严禁出现 `Progress Update` 文本**；附 RFC 8058 一键头；退订即在 Worker Check 2 写 `skipped_unsubscribed` 并正常结束 Job |
| **33** | `trade.contact_disclosed` | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T14`, `V2-T18` | **正文中严禁打印联系方式明文**，仅引导登录 `/transactions/[publicId]`；排除 `Editor` |
| **34–40** | `trade.completion_claimed` … `trade.transaction_expired`（完成确认与终态 7 项） | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T13`, `V2-T14`, `V2-T18` | #39 明示单方取消发起角色；#37/#40 超时 Worker 幂等投递；`Suspended` 商家不阻塞对手方收到相应状态通知 |
| **41–42** | `trade.topic_disputed_warning`、`trade.merchant_suspended_warning` | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T14`, `V2-T17`, `V2-T18` | 高优先级警示推向全部存量未完结交易参与方（#42 推向对手方） |
| **43–44** | `trade.review_invited`、`trade.review_or_reply_received` | 路径 B Outbox / **`trade_updates` (可退订)** | `V2-T07`, `V2-T08` | `V2-T16`, `V2-T08`, `V2-T18` | 仅 `Completed` 后由 #43 邀请，过窗公开或回复触发 #44；附 RFC 8058 头且支持退订拦截 |
| **45–49** | `moderation.report_submitted` … `moderation.governance_action_notice`（举报与治理 5 项） | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T15`, `V2-T17`, `V2-T18` | 仅限举报人或受处置方，**严禁泄露内部 `resolution_note` 或他人隐私** |
| **50–51** | `legal.policy_major_update`、`legal.policy_reacceptance_required` | 路径 B Outbox / `mandatory` | `V2-T07` | `V2-T04`, `V2-T17`, `V2-T18` | 分片防突发拥塞与限频；仅向仍在允许白名单域名内的有效用户外发 |
| **52–59** | `privacy.request_submitted` … `privacy.account_deletion_completed`（隐私请求与删除 8 项） | #53 路径 A / 其余路径 B / `mandatory` | `V2-T07` | `V2-T06`, `V2-T17`, `V2-T18` | #53 核验 Token 走路径 A 禁入 Outbox；失白名单用户受控走安全会话下载或人工交付，绝不向非白名单域发 #52–59 |
| **60–63** | `community.mention`、`community.topic_reply`、`community.watch_reply`、`community.upvote_aggregate` | 路径 B Outbox / **`community_activity` (可退订)** | `V2-T07`, `V2-T08` | `V2-T08`（V1 社区通知邮件化改造）+ `V2-T18`, `V2-T19` | 完整承接 V1 站内通知邮件分支；#63 按对象聚合不逐赞轰炸；附 RFC 8058 一键退订头，退订后**不影响站内通知** |

---

## 4. 对 GitHub 现有 V2 草案（PR `#43`、Epic `#24`、Issues `#25–#42`）处置建议（待确认提案）

> **当前状态**：依指令保持全部原有草案不变；以下处置建议需待产品负责人审批后再另行执行。

| 现有 GitHub 实体 | 原草案内容 | 处置建议 | 理由（对应 Q1–Q17） |
| :--- | :--- | :--- | :--- |
| **Draft PR `#43`** | `docs/hellopit-v2-product-spec` 分支旧草案 | **建议更新或关闭重建** | 该草案含大量未经批准的 Giveaway/LinkDirectory/Messaging 规范及 `en` 回退规则；应改为提交本次定案后的官方文档集 |
| **Epic `#24`** | HelloPit V2 总 Epic | **更新正文与子任务清单** | 同步收敛为四大核心主干 + 7 Milestones / `V2-T01–T20` 新拆分 |
| **`#33` 交易专属沟通** | 独立 Messaging 会话与私有附件 | **建议关闭（标 `wontfix / deferred-to-v2.x`）** | Q9 正式采用方案 A：V2 不建独立聊天模块，改为 `InProgress` 后受控联系方式交换 + `Progress Update` |
| **`#36` Giveaway / `#37` Link Safety / `#38` Link Directory / `#39` 签到升级与 Block** | 运营抽奖、外链中间页、友链目录、签到与拉黑 | **建议关闭（标 `out-of-scope-v2`）** | Q1 正式将上述 5 项移出 V2 核心主干（保留 V1 Markdown 基础外链安全） |
| **`#25` 全球化 / `#26` 法律版本 / `#27` 隐私请求** | 原 i18n 与合规任务 | **重写验收标准（对应 `V2-T02`, `V2-T04`, `V2-T05`, `V2-T06`）** | 修正默认与缺失回退为 `zh-CN`，拆分独立的 `Jurisdiction Feature Gate`，剥离重型工单设想 |
| **`#28`–`#30` Merchant 体系** | 原商家角色（`Staff`）与公开页 | **重写（对应 `V2-T09`–`V2-T11`）** | 修正为个人 1:1 防多号、`Owner / Trade Manager / Editor` 三层隔离及双轨发帖权 |
| **`#31`–`#32` Marketplace** | 原混用 `Requested/InProgress` 9 态交易模型 | **拆分为 `V2-T12`、`V2-T13`、`V2-T14`** | 分离 `Trade Intent` 与五态 `Trade Transaction`，纳入三元主体、联系方式交换、进度与 `Expired`/`Suspended` 联动 |
| **`#34` Transaction Dispute** | 含交易 `Disputed` 态、私有证据上传与重开 | **重写为 `V2-T15`** | 收敛为仅社区治理的交易异常举报，移除交易 `Disputed` 态、重开与私有证据附件系统 |
| **`#35` Trade Review / `#40`–`#42` 收尾** | 评价与后台/测试/上线 | **更新为 `V2-T16`–`V2-T20`** | 补充双盲发布、主体维度防刷、白名单后台及邮件测试矩阵 |
| **新增专项任务（原草案完全遗漏）** | 无 | **建议新增独立 Issues：`V2-T03`（邮箱白名单）、`V2-T07`（邮件模板目录+SMTP MIME）、`V2-T08`（偏好中心+RFC 8058 退订）** | 原 `#25–#42` 完全缺失全站中央邮箱域名白名单、63 项模板目录及一键退订系统 |

---

## 5. Q1–Q17 与三项补充专项 100% 覆盖率核验矩阵

| 决策源 | 核心规则要点 | 归属文档与 ADR | 映射工程切片 |
| :--- | :--- | :--- | :--- |
| **Q1** | 四大核心主干；移出 Giveaway/友链赞助/外链中间页/Member Block/签到升级；保留 V1 外链安全 | `PRD.md`, `DELIVERY-PLAN.md`, `ADR-0015` | 全范围裁剪 + `#33/#36/#37/#38/#39` 移出 |
| **Q2** | `TL` / `Verification` / `Reputation` 正交独立；`TL3+` 个人 或 `Verified Merchant` 双轨发帖；商家反滥用风控 | `ADR-0010`, `PRD.md`, `API-AND-PERMISSIONS.md` | `V2-T11` |
| **Q3** | `sell`/`service`/`buy` 适用、`deal` 排除；非发帖方发起→发帖方接受；`Trade Party`/`Actor Member`/`Trade Role` 分离 | `ADR-0011`, `GLOSSARY.md`, `DOMAIN-MODEL.md` | `V2-T12` |
| **Q4** | `Trade Topic 1:N Transaction`；主体级 `Pending` 唯一；离 `Active` 关未决意向且隔离存量交易；多单二次确认 | `ADR-0011`, `DOMAIN-MODEL.md` | `V2-T12`, `V2-T14` |
| **Q5** | `Trade Intent` 独立实体；`Pending`→5 不可逆终态；接受同事务建单；防并发/幂等及不删历史 | `ADR-0011`, `DOMAIN-MODEL.md` | `V2-T12` |
| **Q6** | 建单即 `InProgress`；追加自述 `Progress Update`；`CompletionPending` 严格双方确认；超时/撤回/退回返回 `InProgress` | `ADR-0011`, `DOMAIN-MODEL.md` | `V2-T13`, `V2-T14` |
| **Q7** | `InProgress` 单方必填原因 `Cancelled`；`CompletionPending` 禁直跳取消；`last_meaningful_activity_at` 超时 `Expired` | `ADR-0011`, `DOMAIN-MODEL.md` | `V2-T13`, `V2-T14` |
| **Q8** | 个人 1:1 无团队；企业 `Owner`/`Trade Manager`/`Editor`（Editor 零交易权）；撤权即生效保留历史；失效分层处置（含 `CompletionPending` 防死锁）及最后 Owner 失联恢复 | `ADR-0010`, `DOMAIN-MODEL.md`, `API-AND-PERMISSIONS.md` | `V2-T09`, `V2-T14`, `V2-T17` |
| **Q9** | 暂缓站内聊天模块；`InProgress` 后单笔受控联系方式授权披露/撤回/终态隐藏 + `Progress Update`（不泄进邮件） | `ADR-0012`, `DOMAIN-MODEL.md`, `EMAIL-EVENT-MATRIX.md` | `V2-T14`, `V2-T07` |
| **Q10** | 交易异常举报复用 Moderation 仅做社区治理（5 态均可报、不改交易态、不重开 `Completed`、无私有证据附件系统） | `ADR-0013`, `DOMAIN-MODEL.md`, `API-AND-PERMISSIONS.md` | `V2-T15` |
| **Q11** | 仅限 `Completed` 双盲双向 `Trade Review`（含自动公开 Worker）；按 `Trade Party` 归属；短期防刷；不可随意改删、仅 1 次回复；独立声明 | `ADR-0013`, `DOMAIN-MODEL.md` | `V2-T16` |
| **Q12** | 申请状态与经营态分离；最小公开资料与准确核验徽章；私有敏件隔离加密、到期提醒 Worker 与非永久原件保存 | `ADR-0010`, `DOMAIN-MODEL.md`, `PRD.md` | `V2-T10`, `V2-T11` |
| **Q13** | 首发 `zh-CN`（默认+唯一缺失回退）+ `en`（可选）；保留 V1 无前缀路径；UTC+IANA 时区；ISO 4217；UGC 不翻译；CI 校验 | `ADR-0008`, `PRD.md`, `RISK-REGISTER.md` | `V2-T02` |
| **Q14** | ISO 3166-1 四类地区字段分离；配置化地区开关；未配置禁商家入驻（`403 JURISDICTION_RESTRICTED`）；IP 仅作辅助风控 | `ADR-0008`, `DOMAIN-MODEL.md`, `API-AND-PERMISSIONS.md` | `V2-T05` |
| **Q15** | 8 份不可变版本文档；三级显式同意与 Major Revision `409`（精确拦截与放行清单）；区分条款/隐私告知/Cookie/可选 Consent | `ADR-0009`, `DOMAIN-MODEL.md`, `API-AND-PERMISSIONS.md` | `V2-T04` |
| **Q16** | 标准化隐私请求流（含无法登录入口）；Worker 异步脱敏导出（第三人过滤）；删除权与唯一 Owner 拦截/历史保留边界 | `ADR-0009`, `DOMAIN-MODEL.md`, `RISK-REGISTER.md` | `V2-T06`, `V2-T09` |
| **Q17** | 保留 V1 8 模块 + 新增 `merchant`/`marketplace`/`legal`（DAG 分层防环）；扩展 `notification`/`identity`/`shared`；`/api/v1/*` 增量兼容 | `ADR-0015`, `DOMAIN-MODEL.md`, `API-AND-PERMISSIONS.md` | `V2-T01`, `V2-T18`, `V2-T20` |
| **专项 9.1–9.7** | 63 项场景（62 模板 ID）双路径投递（明文 Token 直发禁入 Outbox）、V1 认证邮件迁移、`SmtpMailAdapter` MIME+防注入、`zh-CN` 整封回退 | `ADR-0014`, `EMAIL-TEMPLATE-CATALOG.md`, `EMAIL-EVENT-MATRIX.md` | `V2-T07` |
| **专项 9.8–9.10** | `/settings/notifications/email`、`/email/unsubscribe`、`GET` 只读/`POST` 生效、RFC 8058 一键退订、硬退信/投诉抑制与拦截态不重试 | `ADR-0014`, `EMAIL-TEMPLATE-CATALOG.md`, `EMAIL-EVENT-MATRIX.md` | `V2-T08` |
| **专项 9.11** | 全站中央邮箱域名白名单（唯一事实源 Default Deny、IDNA 精确匹配、发件域隔离、OAuth 三路径防绕过、15 触点与退订例外） | `ADR-0014`, `EMAIL-DOMAIN-ALLOWLIST.md`, `API-AND-PERMISSIONS.md` | `V2-T03` |
