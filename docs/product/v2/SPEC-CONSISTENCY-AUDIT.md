# HelloPit V2 独立规格审计与交付前一致性报告（SPEC-CONSISTENCY-AUDIT）

> **审计日期**：2026-12-14  
> **审计性质**：第二轮独立严格规格审计（交叉核验 V2 全部正式文档、V1 冻结 ADR 与仓库实际代码/Drizzle Schema/Migration/ESLint 基线）  
> **审计边界**：仅审查与修正 V2 规格文档；零改动 `src/` 业务代码、`drizzle/` 迁移 SQL、`package.json`、`eslint.config.mjs` 及 V1 冻结 ADR（`0001`–`0007`）；未执行 Git Commit/Push/Merge，未触碰 GitHub Draft PR `#43`、Epic `#24` 及草案 Issues `#25–#42`。

---

## 1. 审计范围

本次独立审计对照 **Q1–Q17 已批准产品决策 + 三项全局专项（简体中文默认及唯一回退、集中式邮件模板与 RFC 8058 退订、全站中央邮箱域名白名单 Default Deny）**，结合仓库真实 V1 代码结构，逐一覆盖以下 9 大领域：
1. 产品决策完整性（Q1–Q17 与明确排除项的一致性）；
2. 交易领域模型安全（主体/操作人/角色分离、并发加锁顺序、部分唯一约束、防自买自卖、`CompletionPending` 与 `Suspended` 边界、评价防刷）；
3. 商家认证与隐私安全（个人跨号密码学去重、敏件存储隔离与最小留存、Owner 转移防越权、最后 Owner 失联恢复）；
4. 邮件系统专项核验（63 项场景清单、触发条件、`zh-CN`/`en` 整封回退、`SmtpMailAdapter` MIME 与防注入、RFC 8058、GET 扫描器防误触、双路径与明文 Token 安全、拦截终态不进死信、退信/投诉抑制）；
5. 邮箱域名白名单专项核验（全 15 触点、Default Deny、IDNA 标准化顺序、唯一事实源消除 `email_domain_status` 漂移、平台 `MAIL_FROM` 发件域隔离、入站邮件排除声明、OAuth 三路径与密码重置防枚举）；
6. 法律政策与隐私审计（8 份文档、非执业法务审定正文声明、拒绝重大修订 `409` 拦截与放行清单、导出第三人隐私过滤、注销联动与法定保留例外、分地区 SLA）；
7. 数据库迁移与 V1 兼容性核验（Stage 1–5 迁移顺序、PostgreSQL 17 元数据操作与 `lock_timeout`、V1 回填、向前兼容回滚、以及 `topics.author_party_type`/`merchant_id`、`accounts.locale`/`time_zone`、移除 `accounts.email_domain_status`、`reports`/`moderation_logs`/`purge_tombstones.target_type` 扩宽）；
8. 11 模块边界与 DAG 分层（防循环依赖、`EmailDispatchPort` 与 Outbox 破环、`eslint.config.mjs` 守卫）；
9. 交付计划与任务覆盖率（7 Milestones / `V2-T01`–`V2-T20` 前置依赖 DAG、迁移归属、自动化测试与 V1 既有测试回归）。

---

## 2. 实际读取的文件清单

本报告中全部事实、行号、符号名与结构判断均基于本次会话实际读取的文件内容：

### 2.1 V2 规格文档与词表（共 18 份，包含修订前原始读取与修订后写入）
- `GLOSSARY.md`（V1 基线术语 + V2 扩展领域语言）
- `docs/adr/0008-globalization-zh-cn-default-and-jurisdiction-gates.md`
- `docs/adr/0009-legal-policy-versioning-and-privacy-requests.md`
- `docs/adr/0010-merchant-identity-dual-track-eligibility-and-roles.md`
- `docs/adr/0011-trade-intent-and-transaction-lifecycle-with-party-separation.md`
- `docs/adr/0012-controlled-contact-exchange-without-messaging-module.md`
- `docs/adr/0013-transaction-anomaly-reports-and-blind-trade-reviews.md`
- `docs/adr/0014-centralized-email-templates-unsubscribe-and-domain-allowlist.md`
- `docs/adr/0015-v2-modular-boundaries-and-v1-api-compatibility.md`
- `docs/product/v2/README.md`
- `docs/product/v2/PRD.md`
- `docs/product/v2/DOMAIN-MODEL.md`
- `docs/product/v2/API-AND-PERMISSIONS.md`
- `docs/product/v2/EMAIL-TEMPLATE-CATALOG.md`
- `docs/product/v2/EMAIL-EVENT-MATRIX.md`
- `docs/product/v2/EMAIL-DOMAIN-ALLOWLIST.md`
- `docs/product/v2/RISK-REGISTER.md`
- `docs/product/v2/DELIVERY-PLAN.md`

### 2.2 V1 冻结 ADR 与实际仓库代码/配置（交叉核验基线）
- V1 ADR：`docs/adr/0003-lightweight-trade-without-escrow-or-payments.md`、`docs/adr/0004-trade-topic-as-extended-topic-without-dm.md`、`docs/adr/0006-modular-monolith-boundaries-and-api-layering.md`、`docs/adr/0007-stateful-sessions-and-mandatory-email-verification.md`
- 工程与边界配置：`eslint.config.mjs`、`src/shared/env.ts`、`src/shared/db/schema.ts`、`src/shared/db/migrate.ts`
- 邮件、Outbox 与 Worker：`src/shared/adapters/mail.ts`、`src/shared/outbox/schema.ts`、`src/shared/outbox/index.ts`、`src/worker/index.ts`、`src/worker/jobs.ts`
- 业务模块 Schema 与 Service：`src/modules/identity/schema.ts`、`src/modules/identity/validators.ts`、`src/modules/identity/service.ts`、`src/modules/identity/oauth-service.ts`、`src/modules/identity/lifecycle-service.ts`、`src/modules/discussion/schema.ts`、`src/modules/discussion/service.ts`、`src/modules/discussion/trade-service.ts`、`src/modules/moderation/schema.ts`、`src/modules/moderation/service.ts`、`src/modules/notification/schema.ts`

---

## 3. Q1–Q17 与三项全局专项覆盖情况核验

| 决策条目 | 核验状态 | 一致性与覆盖说明 |
| :--- | :---: | :--- |
| **Q1** 核心主干与剔除范围 | **通过** | 四大主干纳入范围清晰；Giveaway、友链目录、外链跳转中间页（保留 V1 外链安全）、Member Block、签到升级、站内聊天、私有证据系统均明确排除；并补充声明入站邮件与非正式法务文本边界 |
| **Q2** 商家认证与 TL3+ 正交双轨 | **通过** | `TL`/`Verification`/`Reputation` 三维严格正交；`GLOSSARY.md` 与 `DOMAIN-MODEL.md` 已同步增补商家双轨发帖与企业授权成员接管规则 |
| **Q3** 交易适用类型与三元分离 | **通过** | 覆盖 `sell`/`service`/`buy` 排除 `deal`；非发帖方发起→发帖方接受；强制分离 `Trade Party`、`Actor Member`、`Trade Role`；补齐 4 层防自买自卖矩阵 |
| **Q4** Topic 与 Transaction `1:N` | **通过** | 1:N、主体级 `Pending` 唯一、Topic 离 `Active` 关闭待处理意向且隔离存量交易、防误操作二次确认均一致；已解决反向加锁死锁隐患 |
| **Q5** `Trade Intent` 独立生命周期 | **通过** | `Pending` → 5 不可逆终态（修正 `GLOSSARY.md` 措辞歧义），接受同事务建单含 `Idempotency-Key` 与防重部分唯一索引 |
| **Q6** 五态交易与完成确认 | **通过** | 建单即 `InProgress`、`Progress Update` 追加自述、`CompletionPending` 严格双方确认且禁同人双签、超时/撤回/退回返回 `InProgress`，已补全 `trade_completion_claims` 单 `Pending` 约束 |
| **Q7** 单方取消与无活动过期 | **通过** | `InProgress` 必填原因单方 `Cancelled`、`CompletionPending` 禁直跳取消、`last_meaningful_activity_at` 超时 `Expired` 与完整语义免责均一致 |
| **Q8** 商家主体角色与失效处置 | **通过** | 个人 1:1 密码学跨号去重 + `Suspended` 防换号；企业 `Owner`/`Trade Manager`/`Editor` 隔离、转移原子降级、最后 Owner 失联恢复、以及 `Suspended` 下 `CompletionPending` 防死锁已补全 |
| **Q9** 交易专属沟通边界 | **通过** | 暂缓站内聊天，保留单笔授权联系方式披露/撤回/终态隐藏 + `Progress Update`，严格禁止进入邮件与公开缓存 |
| **Q10** 交易异常举报 | **通过** | 复用 `moderation`（无交易 `Disputed` 态、不重开 `Completed`、不设私有证据库、严格隔离审核笔记），扩宽 3 张关联表 `target_type` |
| **Q11** 双盲双向 `Trade Review` | **通过** | 仅限 `Completed` 交易同事务校验、双盲同步/定时 Worker 公开、不可改删、1 次回复、短期防刷权重、个人体验免责均覆盖 |
| **Q12** 商家认证流与公开主页 | **通过** | 申请态与经营态分离、独立私有加密存储桶与读取审计、非永久保存敏件原件、精准事实核验徽章与到期提醒 Worker 全覆盖 |
| **Q13** 简体中文默认与唯一回退 | **通过** | `zh-CN` 默认且唯一回退，**已明示整封邮件模板级全量回退**防半中半英混合；保留无前缀 URL；UTC+IANA 时区；ISO 4217 精确数值 |
| **Q14** 地区准入开关 | **通过** | 4 类地区字段分离、配置化开关、未配置禁止认证（`403`）、按地区配 `privacy_request_sla_days`、禁纯 IP 定身份 |
| **Q15** 法律版本与三级同意 | **通过** | 8 份不可变文档、三级显式同意、明确重大修订 `409` 拦截与必须放行操作清单、明示非正式法律审查正文 |
| **Q16** 隐私请求与保留边界 | **通过** | 标准请求流含无法登录入口、异步导出第三人隐私过滤清单、唯一 `Owner` 注销拦截 `409`、假名化交易与审计保留例外 |
| **Q17** 模块边界与 API 兼容 | **通过** | 11 模块有向分层 DAG + `EmailDispatchPort`/Outbox 破环、`eslint.config.mjs` 扩守卫、`/api/v1/*` 兼容 |
| **专项 9.1–9.11** | **通过** | 63 场景（62 模板 ID）、双路径直发/Outbox（禁明文 Token 落库）、拦截正常结束不重试、`SmtpMailAdapter` 补齐、RFC 8058、单一事实源白名单、发件域隔离、入站排除、OAuth/密码重置防绕过均已补全闭环 |

---

## 4. 文档间矛盾清单（均已定位并修正）

1. **矛盾 1 — `GLOSSARY.md` V1 词条与 V2 双轨发帖口径缺失注记**
   - **位置**：`GLOSSARY.md` L31–32（`Trade Topic`）、L72（`Trust Level`）与 L89–167（V2 扩展区）。
   - **矛盾内容**：V1 `Trade Topic` 仅允许 `TL3+ Member` 发布，V2 扩展区未同步增补“代表 `Verified Merchant` 的 `TL0–TL2` 成员也可发布 `Trade Topic`”，导致仅查术语表时出现规则断裂。
   - **处理**：保留 V1 原词条主体，在 V2 扩展区补充 `Trade Topic（V2 双轨准入增补）`。
2. **矛盾 2 — `DOMAIN-MODEL.md` 跨模块直锁 `topics` 表违反 `ADR-0006`/`ADR-0015`**
   - **位置**：`docs/product/v2/DOMAIN-MODEL.md` 原 L73。
   - **矛盾内容**：要求 `marketplace` 接受意向时直接 `SELECT ... FOR UPDATE` 锁定 `topics` 与 `trade_details`，既违背禁止跨模块直接访问内部 Schema 表的边界约束，也与 `discussion` 模块先锁 `topics` 再联动 `marketplace` 形成反向锁死锁风险。
   - **处理**：改为 `marketplace` 通过 `discussion` 公开事务协调契约执行，并确立全系统固定加锁顺序 `topics → trade_details → trade_intents → trade_transactions → trade_completion_claims`。
3. **矛盾 3 — `accounts.email_domain_status` 持久化列与中央 `email_domain_allowlist` 双源漂移**
   - **位置**：`docs/product/v2/DOMAIN-MODEL.md` 原 L12/L34、`API-AND-PERMISSIONS.md` 原 L39、`EMAIL-DOMAIN-ALLOWLIST.md` 原 L80、`EMAIL-EVENT-MATRIX.md` 原 L13、`ADR-0015` 原 L17、`DELIVERY-PLAN.md` 原 L15。
   - **矛盾内容**：一边强调白名单增删必须秒级实时生效，一边又在 `accounts` 维护同步/异步更新的 `email_domain_status` 列，存在大表回填窗口漂移、锁表与重新启用域名后状态卡死矛盾。
   - **处理**：删除 `accounts.email_domain_status` 持久化列，统一以 `email_domain_allowlist` 为全站唯一事实源实时校验。
4. **矛盾 4 — `DOMAIN-MODEL.md` 与 `EMAIL-EVENT-MATRIX.md` 领域事件命名及场景 10/59 路由不一致**
   - **位置**：`DOMAIN-MODEL.md` 原第 4 节（如 `marketplace.intent.state_changed.v1`、`marketplace.review.requested.v1`）vs `EMAIL-EVENT-MATRIX.md` 原第 2 节（无 `.v1` 且细分为 `.created`/`.accepted`/`.invited`）；且原矩阵第 78 行把两个模板并入一个事件。
   - **处理**：全量统一事件命名为 `<module>.<entity>.<action>.v1`（保留 V1 `notification.reply_created` / `notification.upvote_received` 兼容声明），明确拆清 `identity.account.deleted.v1`（场景 10）与 `legal.account_deletion.completed.v1`（场景 59）。
5. **矛盾 5 — `ADR-0014` 与 `EMAIL-DOMAIN-ALLOWLIST.md` 标准化顺序及 `GLOSSARY.md` 状态措辞冲突**
   - **位置**：`ADR-0014` 原 L18（先小写/IDNA 后去尾点）vs `EMAIL-DOMAIN-ALLOWLIST.md` L34–36（先去尾点后 IDNA/小写）；`GLOSSARY.md` 原 L120 将 `Pending` 与五终态混称为五种不可逆终态。
   - **处理**：全部统一为「格式解析 → 去单个尾随根点 → UTS #46 IDNA `domainToASCII` → ASCII 小写 → 精确匹配」，并修正 `Trade Intent` 状态措辞。

---

## 5. 领域模型缺陷分析（对照 11 项交易与商家核心检查点）

| 检查项 | 审计发现与修正后保证 |
| :--- | :--- |
| 1. `Trade Party` 与 `Actor Member` 分离 | `trade_intents` / `trade_transactions` 均显式拆存 `party_type`/`party_id` 与 `actor_account_id`，彻底分离主体与经办人。 |
| 2. `Buyer`/`Seller` 按 Topic 类型映射 | `sell`/`service` 发帖方为 `Seller`、`buy` 发帖方为 `Buyer`，`deal` 彻底排除，非发帖方发起→发帖方接受。 |
| 3. 企业员工代操 Merchant 权限 | 实时校验 `merchant_memberships` 有效 `Owner` / `Trade Manager`；**新增明确 `topics` 企业授权接管规则**（不绑死原发帖员工），彻底弥补 V1 `trade-service.ts` L176 仅检 `authorAccountId` 的缺口；`Editor` 永久禁止读取/操作。 |
| 4. 同 `Actor Member` 双向确认完成 | `trade_completion_claims` 强校验确认方 `actor_account_id` 与交易主体均严禁与发起方相同，且新增 `UNIQUE (transaction_id) WHERE status = 'Pending'` 防双声明竞争。 |
| 5. 同自然人/商家跨账号自买自卖 | 在 `DOMAIN-MODEL.md` 第 3.2 节补充 4 层防自买自卖矩阵：DB `CHECK` 禁同主体、禁 `Member` 与其所属有效 `Merchant` 互交易、禁同 `Actor Member` 双边代表、禁同一关联自然人跨壳对敲。 |
| 6. 同一 `Trade Party` 绕过待处理唯一约束 | `trade_intents` 建主体维度部分唯一索引 `UNIQUE (trade_topic_id, requester_party_type, requester_party_id) WHERE status = 'Pending'`，企业多名员工无法绕过。 |
| 7. Accept/Withdraw/Expire/Topic Close 并发 | 确立全系统固定跨表锁序 `topics → trade_details → trade_intents → trade_transactions → trade_completion_claims`，通过 `discussion` 公开事务协调接口单事务 `FOR UPDATE` 校验并受 `transaction_id` 唯一索引与 `Idempotency-Key` 保护，消除 `40P01` 死锁与双建单。 |
| 8. `CompletionPending` 是否存在无法退出状态 | **修正前存在风险**：`Suspended` 商家存量交易处于 `CompletionPending` 时原文档未明确双方及超时 Worker 的处置。**修正后**：明示商家方禁操作、对手方可确认/必填原因退回/撤回，且超时 Worker 照常到期退回 `InProgress`（不刷新活动时间），100% 无死锁。 |
| 9. `Suspended` 商家是否可能继续操作存量交易 | 在 API 与服务层强制校验商家经营态 `Suspended`，对商家端全部写入（`progress-updates`、`completion-claims` 发起/确认/退回/撤回）一律返 `409 MERCHANT_SUSPENDED_READ_ONLY`，并通知对手方警示。 |
| 10. 员工撤权后历史交易与 `Actor Member` 完整性 | `merchant_memberships` 仅切换 `status = 'revoked'` + `revoked_at` 不删除行；`trade_intents`/`trade_transactions`/`trade_transaction_events` 永久保留原始 `actor_account_id` 不篡改。 |
| 11. `Trade Review` 仅从合法 `Completed` 交易产生 | `(transaction_id, reviewer_party_type, reviewer_party_id)` 唯一约束 + 同事务锁 `trade_transactions` 强校验 `status === 'Completed'` 且在评价窗口期；补充定时 Worker 扫描 `blind_pending` 过窗自动公开。 |
| 12. 个人商家跨号去重、敏件加密与 Owner 恢复 | **已补齐**：强制使用 KMS Keyed HMAC-SHA256（带 `key_version`）或服务商不可逆主体令牌（禁无盐哈希），被 `Suspended` 自然人标 `suspended_blocked` 禁注销换号；`merchant_evidences` 物理隔离加密存储+短时读取审计；Owner 转移同事务原子降级原 Owner；增加最后 Owner 失联的 Admin 高敏审计人工恢复流程与唯一 Owner 注销拦截 `409`。 |

---

## 6. 数据库迁移风险与 V1 兼容性核验

对照仓库真实 `src/shared/db/migrate.ts`（PG Advisory Lock `88420191`）、`src/modules/identity/schema.ts`、`src/modules/discussion/schema.ts`、`src/modules/moderation/schema.ts` 核验结果：

| 迁移对象 | V1 现状 | V2 迁移评估与修正后要求 |
| :--- | :--- | :--- |
| **`accounts.locale`** | 不存在 | Stage 2 新增 `varchar(16) NOT NULL DEFAULT 'zh-CN'`。PostgreSQL 11+ 带常量 `DEFAULT` 为瞬时元数据操作，不重写表，加 `lock_timeout = '3000ms'`。V1 代码无感知，100% 向后兼容。 |
| **`accounts.time_zone`** | 不存在 | Stage 2 新增 `varchar(64) NOT NULL DEFAULT 'UTC'`。瞬时元数据级操作，既有账号默认 `'UTC'`，向后兼容。 |
| **`accounts.email_domain_status`** | 原文档拟新增 | **已决策取消持久化**——不向 `accounts` 表加该列，改由中央白名单 `email_domain_allowlist` 实时判断，彻底消除大表回填与双源漂移风险。 |
| **`topics.author_party_type`** | 不存在 | Stage 2 新增 `varchar(16) NOT NULL DEFAULT 'member'`。瞬时元数据级操作，存量 V1 Topic 自动保持 `'member'`。 |
| **`topics.merchant_id`** | 不存在 | Stage 2 新增 `integer NULL`（**遵循 V1 无跨模块物理外键约定**），存量 V1 Topic 为 `NULL`。一致性约束采用 `CHECK ... NOT VALID` + `VALIDATE CONSTRAINT` 两段式加检；部分索引 `(merchant_id) WHERE merchant_id IS NOT NULL` 使用非事务 `CREATE INDEX CONCURRENTLY`。 |
| **`reports.target_type`** | `varchar(16)` (L18) | 16 字节无法容纳 17 字符 `'trade_transaction'`。Stage 1 扩宽至 `varchar(32)`——在 PG 中无约束纯放宽 `varchar` 上限仅修改 `pg_attribute` 元数据，零表重写；同步补齐 `moderation_logs.target_type`（原 `varchar(24)`）与 `purge_tombstones.target_type`（原 `varchar(16)`）扩宽至 `varchar(32)`。 |
| **`trade_details` 价格/币种** | `varchar(32)` / `varchar(8)` (L111–112) | 原封保留 `trade_details` 不破坏 V1 写路径；新建 `marketplace.trade_transactions` 明确采用 `numeric(20, 8)` + `varchar(3)`，建单时安全解析快照，无法解析的 V1 面议历史帖记为 `NULL` + `is_negotiable = true`。 |
| **迁移顺序与回滚策略** | 无文档说明 | 已在 `DOMAIN-MODEL.md` 新增 **2.1 节** 完整定义 5 阶段迁移顺序、`lock_timeout`、V1 回填规则与 Expand-Contract 向前兼容应用回滚方案。 |

---

## 7. 邮件系统专项审计与遗漏

对照 `EMAIL-TEMPLATE-CATALOG.md`、`EMAIL-EVENT-MATRIX.md`、`ADR-0014` 与 `src/shared/adapters/mail.ts`、`src/shared/outbox/index.ts`、`src/modules/identity/service.ts`、`lifecycle-service.ts` 进行逐项实证核验：

| 核验项 | 核验结论与整改措施 |
| :--- | :--- |
| 1. 63 项场景清单存在性 | **已核实**：目录编号 `1`–`63` 全数存在；场景 `1` 与 `2` 共用 `account.email_verification`，实为 **63 项场景 / 62 个集中唯一 `templateId`**（已明确标明且拆清场景 `10` 与 `59` 路由）。 |
| 2. 每个事件有明确触发条件 | **已核实**：路由矩阵逐一覆盖 63 项场景与接收主体权限过滤（如 `trade.intent_received` 排除企业 `Editor`）。 |
| 3. `zh-CN` 与 `en` 完整性与回退 | **已强化**：明确缺任何 `en` 模板或片段时实行**整封模板级全量回退 `zh-CN`**，禁止半中半英混排。 |
| 4. `SmtpMailAdapter` `multipart/alternative` 与源码真实缺口 | **已核实并补充**：当前 V1 `src/shared/adapters/mail.ts` 仅发 `text/plain`、无 `headers` 字段、无 `Date` 头、硬编码 `@hellopit` 与 `EHLO hellopit.local`、无 CRLF 防注入。已写入规格要求补齐 `headers`、MIME `multipart/alternative`、`Date`/`Message-ID` 域名/`MAIL_EHLO_DOMAIN`、防 CRLF 剥离及行长编码控制。 |
| 5. RFC 8058 一键退订与 `GET` 只读 | **已核实**：仅可选类别附 `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`，`GET` 只读防邮件安全扫描器预取误触发，`POST` 兼容网页 JSON 与 RFC 8058 表单。 |
| 6. 必要邮件不可关闭 & 立即生效 | **已核实**：`mandatory` 类与可选 3 类严格分离；退订立即生效并独立于站内通知。 |
| 7. **P0 修复：含明文 Token 认证邮件禁入 `outbox_events`** | V1 `identity/service.ts`（L251, 491, 791）与 `lifecycle-service.ts`（L226）直接同步调 `mailAdapter.send()` 且硬编码中文。若直接改走 `outbox_events` 会把一次性明文 Token 落库。现确立 **路径 A（内存集中渲染直发，禁落 Outbox）** 与 **路径 B（Outbox 异步投递）** 双路径架构，并明确 `V2-T07` 必须迁出 V1 硬编码文案。 |
| 8. **P0 修复：Outbox/Worker 拦截态禁抛异常进死信** | 对照 `src/shared/outbox/index.ts` L148–190 与 `src/worker/jobs.ts` L110：现规定 Worker 命中 `blocked_allowlist`、`skipped_unsubscribed` 或 `suppressed` 时写 `email_deliveries` 终态并**正常返回结束 Job（不抛异常、不重试、不入 `dead_letter`）**。 |
| 9. 失败、硬退信、投诉、过期 Token、重复投递与零泄露 | **已补齐**：新增 `email_suppressions` 表抑制硬退信与投诉地址；SMTP 5xx 永久失败写 `failed_permanent` 停止重试；新增 `400 INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN`；幂等键防重；严禁泄露私密联系方式、`Progress Update` 文本、敏件与明文 Token。 |

---

## 8. 邮箱域名白名单专项审计与绕过风险

1. **15 类触点逐一核验**：注册、密码登录、邮箱验证、重发验证、密码重置、换绑发起、换绑确认、旧邮箱告警、GitHub OAuth、企业邀请、Owner 转移邀请、商家通知、交易通知、其余业务邮件及未来扩展触点，已全部纳入。
2. **核心规则核验**：Default Deny、`EMPTY_ALLOWLIST → DENY`、统一标准化顺序（拆分校验并禁 IP/空标签 → 去单个尾随根点 → IDNA `domainToASCII` → ASCII 小写 → 精确匹配）、默认禁子域名继承、严禁子串/后缀匹配（拦截 `notgmail.com` / `gmail.com.attacker.example`）、全局版本化缓存即时失效、Admin 审计日志均一致且可落地。
3. **关键 P0 修复 1 — 消除 `email_domain_status` 双源漂移**：删除 `accounts.email_domain_status` 持久化列，全部业务入口与 Worker 发送前均直接实时查询中央 `email_domain_allowlist` 唯一事实源。
4. **关键 P0 修复 2 — 平台发件域与收件域隔离 + 入站排除**：明确 `MAIL_FROM` 平台发件身份不受用户收件白名单拦截；明确入站邮件不属于 V2 范围。
5. **关键 P0 修复 3 — GitHub OAuth 与密码重置防绕过**：对照 `src/modules/identity/oauth-service.ts` 封堵了无白名单邮箱 OAuth 建号与 `provider_email` 滥用，限定被移出域账号借 OAuth/已有会话登录后仅允许受限自救操作（换绑白名单邮箱/登出/退订/隐私请求）；明确密码重置先查白名单再查库，防止邮箱存在性探测。

---

## 9. 法律与隐私风险审计

1. **8 份政策体系与同意节点**：覆盖 `ToS`、`Privacy Policy`、`AUP`、`Merchant Terms`、`Trade Disclaimer`、`IP / Copyright Policy`、`Content Reporting Policy`、`Cookie Policy`；不可变版本存储与三级同意留痕完整。
2. **已补强声明（P1-8）**：在 `PRD.md`、`API-AND-PERMISSIONS.md`、`DELIVERY-PLAN.md` 显式声明**当前仅定义技术与流程规格，不等于已经过执业律师审定的正式法律正文，亦不宣称单一默认配置自动满足全球所有司法辖区法规**。
3. **已补强操作边界（P1-8/P1-9）**：
   - 精确列出拒绝重大政策修订（`409 LEGAL_ACCEPTANCE_REQUIRED`）时的**拦截写操作清单**与**必须放行清单**（不得阻断登出、退订、隐私请求与账号注销）。
   - 明确数据导出中**强制剔除第三方私密联系方式、审核内参、他人身份材料与内部风控分**。
   - 明确账号注销联动：企业唯一活跃 `Owner` 返回 `409 LAST_MERCHANT_OWNER_CANNOT_DELETE`；个人商家同步退市（`Suspended` 保留自然人防绕过标记）；交易历史与审计日志采用假名化依法留存。
   - 将隐私请求响应期限从隐含固定值明确为 `jurisdiction_policies.privacy_request_sla_days` 按地区可配置。

---

## 10. GitHub 交付任务覆盖率核验

对 `DELIVERY-PLAN.md` 第 3 节（7 个 Milestones / `V2-T01`–`V2-T20`）逐项核验后发现：第一轮仅列出概括摘要，缺少前置依赖 DAG、数据库迁移对应关系、自动化测试与 V1 回归要求，且有 7 项规格要求未明确落入切片。**本轮已全部补齐 3.1 节详细工程规格表**：
- 依赖 DAG 验证 **6 波次完全无环**（Wave 0 `V2-T01` → Wave 6 `V2-T20`）。
- 补齐 7 项原先隐含遗漏的要求落位：`V2-T07`（迁出 V1 硬编码认证发信）、`V2-T09`（最后 Owner 失联恢复与唯一 Owner 注销拦截）、`V2-T10`（商家认证到期提醒 & 到期自动转 `Expired` Worker）、`V2-T08`（`email_suppressions` 退信抑制与拦截态不重试）、`V2-T16`（双盲评价定时公开 Worker）、`V2-T11`（企业授权成员接管原 `Trade Topic` 状态）、`V2-T06`（无法登录用户受控公开隐私请求入口）。
- `V2-T18`/`V2-T19`/`V2-T20` 显式强制要求覆盖 **V1 全部 49 个 Vitest + 5 个 Playwright E2E 回归测试**，确保 V1 能力零退化。

---

## 11. P0 / P1 / P2 汇总问题清单

### P0 阻塞级（共 10 项，均已修正）
| 编号 | 所在文档与定位 | 问题摘要与实际依据 | 状态 |
| :--- | :--- | :--- | :---: |
| **P0-1** | `GLOSSARY.md` L31–32, L72, L89–167 | 术语表未同步体现 V2 商家双轨发帖豁免规则 | **已修正** |
| **P0-2** | `DOMAIN-MODEL.md` 原 L73 | `marketplace` 直接跨模块锁定 `topics` 违反边界且与关帖反向加锁死锁；缺 `claims` 单 `Pending` 唯一约束 | **已修正** |
| **P0-3** | `DOMAIN-MODEL.md` 第 3.2 节 | 缺 4 层跨维度防自买自卖矩阵与 DB `CHECK` 约束 | **已修正** |
| **P0-4** | `DOMAIN-MODEL.md` 原 L51、`ADR-0010` | 个人跨号去重允许无盐哈希且未封堵 `Suspended` 自然人换号重申 | **已修正** |
| **P0-5** | `EMAIL-EVENT-MATRIX.md` & `identity/service.ts` L251/491/791 | 未区隔含明文 Token 直发（禁落 Outbox）与 Outbox 异步路径，且未说明迁出 V1 硬编码邮件 | **已修正** |
| **P0-6** | `EMAIL-EVENT-MATRIX.md` & `outbox/index.ts` L148–190 | Worker 抛异常进重试/`dead_letter`，未明文规定白名单/退订/抑制拦截必须写终态后正常返回结束 Job | **已修正** |
| **P0-7** | `DOMAIN-MODEL.md` L12/34 等 6 份文档 | `accounts.email_domain_status` 持久化列造成大表回填与双源漂移冲突 | **已修正** |
| **P0-8** | `EMAIL-DOMAIN-ALLOWLIST.md` & `shared/env.ts` L40 | 未隔离平台 `MAIL_FROM` 发件域与用户收件域，且未声明入站邮件不在 V2 范围 | **已修正** |
| **P0-9** | `EMAIL-DOMAIN-ALLOWLIST.md` & `oauth-service.ts` L271–520 | 缺少 GitHub OAuth 建号/自救会话边界/绑定防绕过与密码重置先验白名单防枚举说明 | **已修正** |
| **P0-10** | `DOMAIN-MODEL.md` 第 2 节、`moderation/schema.ts` L18/46/87 | 缺 Stage 1–5 迁移顺序、PG 锁表与 `lock_timeout`、V1 回填、回滚方案及 `moderation_logs`/`purge_tombstones` 扩宽 | **已修正** |

### P1 重要级（共 11 项，均已修正）
| 编号 | 所在文档与定位 | 问题摘要与实际依据 | 状态 |
| :--- | :--- | :--- | :---: |
| **P1-1** | `GLOSSARY.md` 原 L120 | `Trade Intent` 状态措辞误把 `Pending` 与 5 种不可逆终态混列 | **已修正** |
| **P1-2** | `DOMAIN-MODEL.md` 第 2 节、`discussion/trade-service.ts` L176 & `service.ts` L215 | 未明确商家 `Trade Topic` 的企业接管权限与独立商家风控（脱离 V1 个人 TL0 限流/外链报错） | **已修正** |
| **P1-3** | `DOMAIN-MODEL.md` 第 3.2.2 节、`discussion/schema.ts` L111–112 | 缺 `trade_transactions` 精确金额 SQL 类型、快照解析规则、核心查询索引与 `Completed`-only 事务锁校验 | **已修正** |
| **P1-4** | `DOMAIN-MODEL.md` 第 3.2.2 节、`ADR-0010`、`API-AND-PERMISSIONS.md` | 未明确 `Suspended` 商家存量 `CompletionPending` 交易的 4 项操作权限防死锁规则 | **已修正** |
| **P1-5** | `DOMAIN-MODEL.md` 第 3.1 节、`ADR-0010`、`API-AND-PERMISSIONS.md` | 敏件与 V1 公开媒体隔离审核不具体、Owner 转移原子降级缺失、最后 Owner 失联恢复路由缺失 | **已修正** |
| **P1-6** | `EMAIL-TEMPLATE-CATALOG.md`、`EMAIL-EVENT-MATRIX.md`、`DOMAIN-MODEL.md` | 63 场景 vs 62 模板表述、整封回退 `zh-CN`、场景 10/59 拆分、`SmtpMailAdapter` 真实安全缺陷（`Date`/`EHLO`/CRLF/行长）、Token 过期码、`email_suppressions` 与 Outbox 事件名统一 | **已修正** |
| **P1-7** | `ADR-0014` L18、`EMAIL-DOMAIN-ALLOWLIST.md` | 统一 IDNA 标准化顺序、禁 IP 字面量与空标签、无登录隐私请求遇被移出域合规边界说明 | **已修正** |
| **P1-8** | `PRD.md`、`API-AND-PERMISSIONS.md`、`DELIVERY-PLAN.md` | 缺少“非执业法务审定正文”免责，缺少重大修订 `409` 拦截与必须放行清单 | **已修正** |
| **P1-9** | `DOMAIN-MODEL.md` 第 3.3 节、`identity/lifecycle-service.ts` L592–663 | 缺分地区 `privacy_request_sla_days`、导出包第三人隐私过滤清单、唯一企业 Owner 注销拦截 `409` 与个人商家注销联动 | **已修正** |
| **P1-10** | `DOMAIN-MODEL.md` 第 1.1 节、`ADR-0015` | 缺 11 模块有向同步调用分层 DAG 及 `EmailDispatchPort`/Outbox 防循环依赖破环设计 | **已修正** |
| **P1-11** | `DELIVERY-PLAN.md` 第 3 节 | `V2-T01`–`V2-T20` 缺依赖 DAG、迁移、测试清单、V1 回归及 7 项需求切片映射 | **已修正** |

### P2 优化级（共 2 项，均已修正）
| 编号 | 所在文档与定位 | 问题摘要与处理 | 状态 |
| :--- | :--- | :--- | :---: |
| **P2-1** | `API-AND-PERMISSIONS.md` 第 1、3 节 | 权限矩阵拆开交易只读与推进权、明示 Moderator/Admin 永不代操、增补 3 个规范错误码 | **已修正** |
| **P2-2** | `docs/product/v2/README.md` | 导航表补入 `SPEC-CONSISTENCY-AUDIT.md` 并同步“63 场景 / 62 唯一模板 ID” | **已修正** |

---

## 12. 修正记录（本轮文档修订清单）

本轮共直接修正 **13 个现有 V2 文档** 并新建 **本审计报告（共 14 个受检/修改文件）**，V1 源码、配置与 V1 冻结 ADR 保持零改动：

1. `GLOSSARY.md`：修正前无 V2 `Trade Topic` 双轨注记、且 `Trade Intent` 误把 `Pending` 称作不可逆终态 → 修正后增补注记并区分 `Pending` 与 5 不可逆终态。
2. `docs/adr/0010-merchant-identity-dual-track-eligibility-and-roles.md`：补充 KMS HMAC 防无盐哈希与 `Suspended` 防换号、敏件独立加密隔离、Owner 转移原子降级与失联恢复、`Suspended` 下 `CompletionPending` 防死锁。
3. `docs/adr/0011-trade-intent-and-transaction-lifecycle-with-party-separation.md`：修正跨模块直锁内部表矛盾，锁定全局加锁顺序与 `trade_completion_claims` 单 `Pending` 唯一索引及防自买自卖矩阵。
4. `docs/adr/0014-centralized-email-templates-unsubscribe-and-domain-allowlist.md`：补充整封模板 `zh-CN` 回退、双路径直发/Outbox 隔离、拦截态正常终止、硬退信抑制、唯一事实源去除 `email_domain_status`、发件域隔离、入站排除、统一 IDNA 顺序与 OAuth 防绕过。
5. `docs/adr/0015-v2-modular-boundaries-and-v1-api-compatibility.md`：去掉 `email_domain_status` 持久化描述，增补 11 模块有向分层 DAG、破环机制及排除入站邮件。
6. `docs/product/v2/DOMAIN-MODEL.md`：新增 1.1 节模块 DAG 与 2.1 节 5 步零停机迁移/回滚方案；移除 `accounts.email_domain_status`；扩展 `moderation` 三表 `target_type` 至 `varchar(32)`；补齐 `mail.ts` 安全头/CRLF/行长要求；补齐商家/交易/隐私缺失约束、锁序与防自买自卖；100% 对齐第 4 节事件命名。
7. `docs/product/v2/EMAIL-TEMPLATE-CATALOG.md`：明确整封模板级回退 `zh-CN`、`SmtpMailAdapter` RFC 5322 与 CRLF 防护、含明文 Token 直发禁入 Outbox、Token 过期码 `400`、`email_suppressions` 抑制机制、63 场景/62 唯一模板及场景 10/59 明确拆分。
8. `docs/product/v2/EMAIL-EVENT-MATRIX.md`：确立路径 A（直发）与路径 B（Outbox）架构、Worker 命中拦截写终态并正常返回（禁进死信）、移除 `email_domain_status` 依赖、统一全表事件名并拆分第 10/59 场景行。
9. `docs/product/v2/EMAIL-DOMAIN-ALLOWLIST.md`：统一 IDNA 顺序与格式校验、新增 2.1 节发件域隔离与入站邮件排除、补充密码重置前置防枚举校验、确立中央白名单唯一事实源、细化 GitHub OAuth 三路径与无登录隐私请求边界。
10. `docs/product/v2/API-AND-PERMISSIONS.md`：增补法务免责、细分交易查看与推进矩阵、删去 `email_domain_status` 同步、补充 `409` 重签放行边界、增加 `owner-recovery` 接口及 3 个核心错误码。
11. `docs/product/v2/PRD.md`：补充法务文本非正式审定免责、63 场景/62 模板表述、发件域隔离与入站排除、重大修订放行及唯一 `Owner` 注销拦截说明。
12. `docs/product/v2/RISK-REGISTER.md`：将 `R-05`、`R-08`、`R-09`、`R-12` 升级为涵盖锁序防死锁、单一事实源、双路径防明文入库、拦截禁重试及迁移 `lock_timeout` 的最终控制措施。
13. `docs/product/v2/DELIVERY-PLAN.md` & `docs/product/v2/README.md`：升级第 3 节为完整 20 切片工程规格表（含 `blocked_by` DAG、6 开发波次、迁移、自动化测试与 V1 回归），同步增补 7 项曾遗漏需求落位与导航目录。

---

## 13. 最终审计结论

### 待产品与法务确认清单（未擅自定案）
> **第三轮终审收口更新注记**：下述第 1、2 项产品规则已按产品负责人第三轮正式指令彻底闭合（详见 [FINAL-HANDOFF-REPORT.md](./FINAL-HANDOFF-REPORT.md) 与 [DOMAIN-MODEL.md 第 3.3 节](./DOMAIN-MODEL.md)、[EMAIL-DOMAIN-ALLOWLIST.md 第 5 节](./EMAIL-DOMAIN-ALLOWLIST.md)）；第 3 项全部可配置参数与上线门禁已统一收口至 [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md)。

1. **带未完结交易时的个人自助注销策略**：*(已在第三轮收口闭合 — 见 `DOMAIN-MODEL.md` 第 3.3 节事项 A：可随时发起注销、不因个人交易永久阻断、冻结新增与会话、绝不篡改存量交易、保留法定/原始 `Actor Member` 审计并匿名化其余资料)*。
2. **无法登录用户的邮箱被移出白名单后的法定隐私请求交付方式**：*(已在第三轮收口闭合 — 见 `EMAIL-DOMAIN-ALLOWLIST.md` 第 5 节事项 B：绝不突破白名单外发自动邮件、充分核验后安全认证会话受保护下载优先 + 人工合规交付兜底、换绑白名单邮箱须重验、零 OAuth/Worker 绕过)*。
3. **既有可配置参数确认**：`PRD.md` 第 6 节列出的 8 类初始数值与配置项（开放地区及年龄、允许邮箱域名列表、认证服务商与敏件保存期、商家与交易各时间窗口/频控、各地区 `privacy_request_sla_days` 等）已统一落入 [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md) 作为受控配置门禁，待上线前由产品与执业法务审批注入。

### 总体结论
- **规格就绪判定**：经过本轮独立核验与 10 项 P0 / 11 项 P1 / 2 项 P2 修订后，HelloPit V2 全套文档（`GLOSSARY.md`、`ADR-0008`–`0015` 与 `docs/product/v2/*`）在产品边界（Q1–Q17）、11 模块 DAG 分层、V1 实际 Schema 增量兼容迁移、高并发交易事务防死锁、全站邮件双路径治理与中央邮箱域名白名单方面**已达成内部一致且可直接对齐 V1 真实代码库，足以作为后续进入工程拆单（更新 GitHub Issues/PR）与 Antigravity 开发实施的可靠基线**。
- **实现状态诚实声明**：本阶段仅完成**文档级规格一致性审计与静态修订**，**尚未开始**任何 V2 业务代码、数据库迁移脚本、测试代码或正式法律文本编写；各项功能实现与运行时安全必须待正式批准并按 `V2-T01`–`V2-T20` 逐一开发、测试和验收后方可宣称交付。
