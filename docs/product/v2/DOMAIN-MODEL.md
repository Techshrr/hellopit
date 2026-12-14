# HelloPit V2 领域模型与数据结构规格

> **状态**：已定案基线（对应 Q1–Q17 与三项全局专项）  
> **设计原则**：延续 V1 八大垂直模块所有权不变，新增 `merchant`、`marketplace`、`legal` 三个独立模块（共 11 模块），跨模块仅通过公开 Service 或 Outbox 领域事件协作。

---

## 1. 十一大模块上下文地图

| 模块 | 来源 | V2 核心领域职责 | 明确不负责 |
| :--- | :--- | :--- | :--- |
| `identity` | V1 扩展 | Account、Session、TL、OAuth；新增 `locale`、`time_zone`、`residence_country_code`、**中央邮箱域名白名单 (`email_domain_allowlist`) 与实时唯一事实源校验服务**；认证邮件经 `shared` `EmailDispatchPort` 委托集中渲染直发 | 不决定商家经营态，不管理法律正文；**不在 `accounts` 持久化冗余域名状态列** |
| `taxonomy` | V1 保留 | Tab、Node、交易类 Node 标识与节点版主授权 | 不管理商家档案 |
| `discussion` | V1 微扩 | Topic、Reply、Append、V1 `Trade Topic` / `TradeDetails` 五态；`topics` 新增可选 `author_party_type`/`merchant_id` 标识代表商家身份发帖，提供跨模块交易状态校验及商家发帖后授权成员接管原帖能力 | 不拥有 `Trade Intent`、`Trade Transaction` 与私密联系方式授权 |
| `engagement` | V1 保留 | Upvote、Bookmark、Watch、Ignore、Checkin、Credit Ledger、TL 自动评估 | 不承担交易结算、现金兑换或商家声誉 |
| `notification` | V1 扩展 | 站内通知、Outbox；**集中式多语种邮件模板目录、统一认证直发网关+Outbox 事件路由、`email_preferences`、退订安全哈希 Token、RFC 8058 一键退订、`email_suppressions` 硬退信/投诉抑制及邮件投递审计** | 不建独立聊天/Messaging 会话 |
| `moderation` | V1 微扩 | 举报队列、Moderation Log、节点版主边界；扩宽 `reports`/`moderation_logs`/`purge_tombstones` 的 `target_type` 至 `varchar(32)` 支持 `trade_transaction` 等异常举报及举报方可见状态 | 不裁定交易款项/合同责任，不设私有证据附件系统 |
| `media` | V1 保留 | 公开社区图片安全上传、EXIF 清除与对象存储适配 | 不托管高度敏感未加密身份原件供公开直连（与商家私有敏件桶隔离） |
| `search` | V1 保留 | 公开 Topic / 公开商家索引与检索 | 严禁索引任何私有交易、私密联系方式、认证材料与后台内参 |
| `merchant` | **V2 新增** | `Merchant`（Individual/Business）、`MerchantMembership`（`Owner`/`Trade Manager`/`Editor`）、`MerchantApplication`、`MerchantVerificationCase`、`MerchantEvidence`、`MerchantStatusHistory`、商家公开主页 | 不改变 Member `Trust Level`、不处理交易状态机 |
| `marketplace` | **V2 新增** | `Trade Intent`、`Trade Transaction`、`Progress Update`、`CompletionClaim`、单笔交易受控联系方式授权、防重/跨维度防自买自卖约束、`Trade Review` 与 `Merchant Reputation` | 不处理资金/支付/托管，不增设交易 `Disputed` 态，**禁直锁 `discussion` 内部表** |
| `legal` | **V2 新增** | 不可变 `LegalDocument` / `LegalDocumentVersion`、`LegalAcceptance`、`ConsentRecord`、`PrivacyRequest`（按地区配 SLA）、异步导出任务、`RetentionRule`、`JurisdictionFeatureGate` | 不直接物理跨表读写其他模块内部数据 |

### 1.1 十一大模块有向依赖分层（DAG）与破环契约

为防止新增模块造成双向或环形依赖（`eslint.config.mjs` 静态守卫强拦截），同步服务调用严格限定为自下而上单向依赖：
- **L0（共享契约与适配层 `src/shared/`）**：`db`、`outbox`、`queue`、`redis`、`clock`、`public-id`、`i18n/format`、`adapters/mail.ts`、**极简端口接口 `EmailDispatchPort`**（供 `identity` 触发集中认证邮件直发）。
- **L1（基础上下文）**：`identity`、`taxonomy`、`legal`（相互不形成循环；`identity` 仅依赖 `EmailDispatchPort` 接口而不反向 `import` `notification`）。
- **L2（领域核心与辅助服务）**：`merchant`、`media`、`moderation`、`discussion`、`engagement`、`notification`、`search`（其中 `discussion` 可只读/事务校验调用 `merchant` 公开契约；`notification` 实现并向组合根注册 `EmailDispatchPort`，只读调用 `identity` 实时白名单与邮箱偏好校验）。
- **L3（双边交易编排）**：`marketplace`（可同步调用 `identity`、`merchant`、`legal`、`discussion` 公开事务协调接口）。
- **逆向协同破环**：凡 L1/L2 需驱动上层或反向变更状态（如 `discussion` 关帖联动 `marketplace` 关闭待处理意向、`merchant` 到期/退市/暂停联动 `discussion` 与 `marketplace`、任何异步通知与导出），**一律通过同一事务写入 `outbox_events` + BullMQ Worker 异步消费完成**，彻底杜绝双向 `import` 与长事务互锁。

---

## 2. V1 既有结构真实复用与增量迁移盘点

基于对仓库现有 Drizzle Schema 与共享层源码的核验，V2 对 V1 的增量改动保持完全向后兼容（零破坏性删改列）：

1. **`src/shared/adapters/mail.ts`**：
   - `MailMessage` 增加可选 `headers?: Record<string, string>`（用于写入 `List-Unsubscribe` 与 `List-Unsubscribe-Post: List-Unsubscribe=One-Click`）。
   - `SmtpMailAdapter` 补齐原生 MIME `multipart/alternative`（同时输出 `text/plain; charset=UTF-8` 与 `text/html; charset=UTF-8` 并编码/折叠防超 998 字符 SMTP 行长限制）、标准 RFC 5322 `Date` 头、配置化 `MAIL_EHLO_DOMAIN` 与真实发件域名 `Message-ID`、并严格剥离所有自定义 Header 及 `Subject`/`From`/`To` 中的 CR/LF（`\r`/`\n`）以彻底防止 SMTP 头部注入；`HttpMailAdapter` 同步透传安全白名单 `headers`。
2. **`src/modules/identity/schema.ts`**：
   - `accounts` 表增量加列：`locale`（`varchar(16)`，默认 `'zh-CN'`）、`time_zone`（`varchar(64)`，默认 `'UTC'`，页面与邮件按此切换）、`residence_country_code`（`varchar(2)`，可空 ISO 3166-1 alpha-2）。**不在 `accounts` 表新增持久化 `email_domain_status` 列**——中央 `email_domain_allowlist` 为唯一事实源，API 仅在响应视图按需实时派生计算只读状态，避免管理员增删大域名时产生全表回填窗口漂移或锁表风险。
   - 新增表：`email_domain_allowlist`、`email_domain_allowlist_audits`（记录标准化域名、启用状态、可选显式子域开关与不可篡改变更审计）。
3. **`src/modules/discussion/schema.ts`**：
   - `topics` 表增量加列：`author_party_type`（`varchar(16)`，默认 `'member'`）与 `merchant_id`（`integer`，可空；严格遵循 V1 跨模块无物理外键约定，由 `discussion` 逻辑校验并加部分索引 `CREATE INDEX CONCURRENTLY ... WHERE merchant_id IS NOT NULL` 与 `CHECK NOT VALID` 约束 `(author_party_type = 'member' AND merchant_id IS NULL) OR (author_party_type = 'merchant' AND merchant_id IS NOT NULL)`）；V1 存量历史帖默认 `'member'` / `NULL` 100% 兼容。
   - `discussion` 权限扩展：当 `author_party_type = 'merchant'` 时，除原作者外允许该商家当前有效 `Owner` / `Trade Manager`（**排除 `Editor`**）在商家仍处于 `Verified` 时接管切换 `Trade Topic` 公开状态（`Active`/`Completed`/`Closed`）与追加 `Append`；通过商家通道发帖时使用独立的**商家级与操作人级反滥用风控**，不直接套用个人 `TL0` 外链阻断与 `TL0` 发帖频控。
   - `trade_details` 与 `trade_status_history` 保留 V1 公开五态不改写语义。
4. **`src/modules/moderation/schema.ts`**：
   - 核验发现当前 `reports.target_type` 为 `varchar(16)`、`purge_tombstones.target_type` 为 `varchar(16)`、`moderation_logs.target_type` 为 `varchar(24)`，而 `'trade_transaction'`（17 字符）与 `'merchant_application'`（20 字符）均可能逼近或超出原限长；须统一增量扩宽 `reports.target_type`、`moderation_logs.target_type` 与 `purge_tombstones.target_type` 至 **`varchar(32)`**，同时将 `reports.target_public_id` 统一评估确认容纳长度（必要时扩至 `varchar(32)` 与 `moderation_logs` 对齐），并在 `reports` 补充可空关联列 `category`、`related_topic_public_id`、`related_merchant_public_id`、`reporter_visible_status`（严格区分内部 `resolution_note` 与对举报人公开的结果摘要）。
5. **`src/modules/notification/schema.ts`**：
   - 新增：`email_preferences`（按 `account_id` 存储各可选分类订阅开关）、`email_unsubscribe_tokens`（仅存 Token SHA-256 哈希，绑定账户与类别，无明文邮箱）、`email_unsubscribe_logs`（退订审计与来源）、`email_suppressions`（按邮箱规范化哈希+渠道记录硬退信 `hard_bounce` 与垃圾邮件投诉 `spam_complaint` 抑制状态，含原因与解除审计）、`email_deliveries`（发送状态、幂等键、模板 ID、域名拦截/偏好跳过/退信抑制/永久失败终态记录，严禁存明文 Token）。

### 2.1 V1→V2 数据库迁移顺序、锁表风险评估、V1 回填与回滚恢复方案

结合 `src/shared/db/migrate.ts`（PG Advisory Lock `88420191` 串行保护）与 PostgreSQL 17 引擎特性，强制执行 **Expand-Contract（只加不删、向前兼容）分阶段迁移规范**：
1. **严格阶段迁移顺序（5 步）**：
   - **Stage 1（共享扩宽与新增独立基表）**：扩宽 `reports`/`moderation_logs`/`purge_tombstones` 的 `target_type` 至 `varchar(32)`（在 PG 中无约束纯放宽 `varchar` 长度仅修改 `pg_attribute` 元数据，**不重写数据页**）；新建 `legal_*`、`email_domain_allowlist*`、`email_preferences`、`email_unsubscribe_*`、`email_suppressions`、`email_deliveries`、`merchant*`、`marketplace*` 新表（零存量锁竞争）。
   - **Stage 2（V1 大表元数据级加列）**：对 `accounts` 加 `locale`（`NOT NULL DEFAULT 'zh-CN'`）、`time_zone`（`NOT NULL DEFAULT 'UTC'`）、`residence_country_code`（`NULL`）；对 `topics` 加 `author_party_type`（`NOT NULL DEFAULT 'member'`）、`merchant_id`（`NULL`）。在 PostgreSQL 11+ 中携带固定常量 `DEFAULT` 的 `ADD COLUMN` 均为**瞬时元数据更新（不重写存量行）**，且必须在事务内配置 `SET LOCAL lock_timeout = '3000ms'` 防长时间等待业务读写锁。
   - **Stage 3（`CHECK` 约束两段式校验）**：`topics` 等大表上的新增 `CHECK` 约束必须先以 `ADD CONSTRAINT ... CHECK (...) NOT VALID` 瞬时落库，随后在独立语句执行 `ALTER TABLE ... VALIDATE CONSTRAINT ...`（仅持 `SHARE UPDATE EXCLUSIVE` 锁，不阻塞并发读写）。
   - **Stage 4（大表非阻塞并发建索引）**：为 `topics(merchant_id) WHERE merchant_id IS NOT NULL` 等已有活跃表追加索引时，若不使用 `drizzle` 默认单事务包裹，必须通过独立非事务迁移脚本执行 `CREATE INDEX CONCURRENTLY`（或严格验证仅低并发窗口建索引），禁止 `ACCESS EXCLUSIVE` 长时间锁死 `topics`/`accounts`。
   - **Stage 5（V1 存量数据回填与幂等性）**：V1 既有 `accounts` 自动继承 `'zh-CN'` / `'UTC'` / `residence_country_code = NULL`；存量 `topics` 自动继承 `'member'` / `merchant_id = NULL`；**`email_domain_allowlist` 绝不在迁移脚本中预置写死测试/生产域名**，由上线发布 Runbook 在开放注册前通过配置脚本或 Admin 审计接口写入，未配置前按 `EMPTY_ALLOWLIST → DENY` 保护运行。
2. **回滚与应急恢复方案**：
   - **代码回滚安全性**：所有新增列均有 V1 兼容默认值或允许 `NULL`，不删除或改名任何 V1 列（保留 `trade_details.price_amount` / `currency` 等既有列），因此在 V2 应用回滚至 V1 镜像时，V1 代码仍可无报错读写原有列（**双版本前向/后向兼容**）。
   - **迁移前快照与只回滚代码优先原则**：生产执行 V2 Migration 前必须保留 PG 物理/逻辑备份；线上故障优先回滚应用容器与关闭功能开关，禁止在已有 V2 新写入数据时直接执行破坏性 `DROP TABLE`/`DROP COLUMN`。

---

## 3. 新增核心模块实体与状态机设计

### 3.1 `merchant` 模块

- **`merchants`**：`id`, `public_id` (12位 Base36), `merchant_type` (`individual` | `business`), `operating_status` (`verified` | `expired` | `withdrawn` | `suspended`), `display_name`, `slug` (唯一商家主页路径), `bio`, `logo_asset_id`, `verification_country_code` (ISO 3166-1), `registration_country_code`, `operating_country_code`, `legal_name` (私有), `public_website_url`, `public_support_url`, `public_contact_info` (仅商家主动勾选公开时展示), `badge_scope`, `verified_at`, `expires_at`, `created_at`, `updated_at`。
- **`individual_merchant_identities`**（自然人跨账号去重锁定）：`merchant_id` (PK/UNIQUE), `natural_person_fingerprint_hash` (UNIQUE 索引), `hmac_key_version` (smallint), `provider_name`, `provider_subject_token` (可空 UNIQUE `(provider_name, provider_subject_token)`), `provider_reference_id`, `identity_status` (`active` | `suspended_blocked`)。
  - **强密码学与防绕过约束**：严禁对身份证号/护照号等敏感个人标识做无盐裸 SHA-256 哈希（防止固定号段彩虹表逆向还原）；必须优先使用 KYC 服务商签发的不可逆稳定自然人主体令牌，或在独立 KMS 保护主密钥下使用标准化 `(country_code + id_type + normalized_id_number)` 计算带版本控制的 Keyed HMAC-SHA256，并在核验完毕后立即丢弃原始证件号码与原件；若某自然人因严重违规被 `Suspended`，`identity_status` 标为 `suspended_blocked`，永久阻止该自然人注销原账号或注册新号再次申领个人商家。
- **`merchant_memberships`**：`merchant_id`, `account_id`, `role` (`owner` | `trade_manager` | `editor`), `status` (`active` | `revoked`), `invited_by_account_id`, `accepted_legal_version_id`, `revoked_at`, `created_at`。
  - **关键约束**：同一 `merchant` 下必须始终存在至少 1 条 `role = 'owner' AND status = 'active'` 记录；Individual Merchant 严禁插入超过 1 条或非绑定本人账户的成员记录；企业 `Editor` 任何查询不得读取交易或意向关联表。
  - **Owner 转移与最后一名 Owner 失联恢复**：Owner 转移采用两阶段原子契约（当前 Owner 重认证发起邀请 → 受邀有效企业成员在效期内重认证接受 → 同事务内更新新成员为 `owner` 并**同步将原 Owner 降级为 `trade_manager` 或标记 `revoked`**，立即切断旧 Owner 转移后越权管理成员/资料的窗口，写不可篡改审计）；当企业最后一名活跃 `Owner` 因账户注销拦截外原因永久失联时，提供仅限 Admin 经线下/合规材料核验后执行的受控恢复接口（指定企业其他实名关联人接任 `owner`，写入 `Moderation Log` 与商家状态审计并向企业原留存联系渠道告警）。
- **`merchant_applications`**：独立申请流表，状态严格限定为 `Draft` → `Submitted` → `UnderReview` → (`NeedsInformation` ↔ `Submitted`) → `Verified` | `Rejected`，含 `rejected_reason`、`allow_reapply`、`submitted_jurisdiction`。
- **`merchant_verification_cases`** & **`merchant_evidences`**：核验记录、审核人、结论、复核时间；`merchant_evidences` 存放于**与 V1 公开社区媒体桶完全物理/权限隔离的独立私有加密 S3 空间/前缀**（开启服务端加密 SSE-KMS/AES-256，禁止生成公开 CDN URL），仅允许已认证审核 Admin 通过单次短时（数分钟级）服务端校验代理或受限预签名读取，每次读取强制写入审核查阅审计日志，并按 `retention_until` 由 Worker 定期清理过期敏件（不默认永久保存证件/执照原件）。
- **`merchant_status_history`**：追加式不可篡改记录每一次 `operating_status` 变化、触发人、理由与时间。

### 3.2 `marketplace` 模块

#### 核心抽象字段规范（三元分离）
在 `trade_intents` 与 `trade_transactions` 及其历史事件中，买卖各方均必须显式存储：
- `party_type` (`'member' | 'merchant'`) & `party_id`（对应 `accounts.id` 或 `merchants.id`）→ 构成 **`Trade Party`**；
- `actor_account_id` → 构成 **`Actor Member`**；
- `buyer_party_type / buyer_party_id` 与 `seller_party_type / seller_party_id` → 固定 **`Trade Role`**。

#### 防自买自卖与跨主体冲突硬性校验矩阵（必须全部在创建意向与接受/确认阶段联合校验）
1. **DB 级同主体拦截约束**：`trade_intents` 与 `trade_transactions` 均设置 `CHECK (NOT (buyer_party_type = seller_party_type AND buyer_party_id = seller_party_id))`；
2. **Member ↔ Merchant 归属自交易拦截**：若一方主体为 `merchant`、另一方主体为 `member`，严禁该 `member` 账号在 `merchant_memberships` 中持有该 `merchant` 的任何有效角色（包含 `owner`、`trade_manager`、`editor`）；
3. **同 `Actor Member` 双向禁止**：同一 `account_id` 严禁在同笔交易既作为发起/接收意向的操作人，又作为对方主体代表；在 `trade_completion_claims` 确认时，声明方与确认方的 `actor_account_id` 及 `party` 均不可相同；
4. **跨主体关联自交易拦截**：若发帖方与请求方虽分别为两个不同 `Merchant` 或其中一方为个人账号，但二者在核验记录或企业成员表上由**同一名活跃操作人同时担任两家关联企业的唯一/共同经办人**、或关联同一个 `Individual Merchant` 自然人主体时，禁止同人跨壳自买自卖刷单。

#### 全局跨模块事务锁序契约（彻底消除死锁 `40P01` 与越界直锁表）
为严格遵守 `ADR-0006`/`ADR-0015` 禁止跨模块直锁 `discussion` 内部表并消除与关帖流程的反向加锁死锁，全系统跨多聚合行加锁顺序强制锁定为：
`discussion.topics → discussion.trade_details → marketplace.trade_intents → marketplace.trade_transactions → marketplace.trade_completion_claims`
其中 `marketplace` 在“接受意向并原子创建交易”时，**不直接 `SELECT ... FOR UPDATE topics` 内部表**，而是将数据库事务传递或委托调用 `discussion` 暴露的公开事务协调函数（如 `lockAndAssertTradeTopicActiveInTx(tx, topicId)`），由 `discussion` 内部先锁 `topics` 与 `trade_details` 校验 `topics.status = 'active'` 且 `trade_details.trade_status = 'Active'` 后，再回到同一事务内锁 `trade_intents` 并原子创建 `trade_transactions`。

#### 3.2.1 `Trade Intent` 聚合
- **表结构**：`trade_intents` (`id`, `public_id`, `trade_topic_id`, `trade_kind` [`sell`|`service`|`buy`], `requester_party_type`, `requester_party_id`, `requester_actor_account_id`, `poster_party_type`, `poster_party_id`, `note`, `status` [`Pending`|`Accepted`|`Declined`|`Withdrawn`|`Expired`|`ClosedByTopic`], `transaction_id` [仅 Accepted 时非空唯一关联], `expires_at`, `close_reason`, `closed_at`, `created_at`, `updated_at`) + 追加式 `trade_intent_events`。
- **数据库级核心约束与索引**：
  - 同一主体同一 Topic 最多 1 条 `Pending` 意向：
    ```sql
    UNIQUE (trade_topic_id, requester_party_type, requester_party_id) WHERE status = 'Pending'
    ```
  - 同一条意向最多生成 1 笔正式交易：`transaction_id` 上设置 `UNIQUE WHERE transaction_id IS NOT NULL`；`Pending` 到期扫描建部分索引 `(status, expires_at) WHERE status = 'Pending'`；列表检索建 `(requester_party_type, requester_party_id, created_at)` 与 `(poster_party_type, poster_party_id, created_at)`。
- **状态转换**：
  - `Pending → Accepted`（发帖方或其有效 `Owner`/`Trade Manager`，依上述全局锁序同事务原子校验与创建 `Trade Transaction`，带 `Idempotency-Key`）
  - `Pending → Declined`（发帖方或其授权交易代表，可选填原因）
  - `Pending → Withdrawn`（发起方或其授权交易代表主动撤回）
  - `Pending → Expired`（超出可配置期限由 Worker 幂等关闭）
  - `Pending → ClosedByTopic`（Topic 离开 `Active` 时触发关闭；Topic 后续重开**绝不复活**旧意向）

#### 3.2.2 `Trade Transaction` 聚合
- **表结构**：`trade_transactions` (`id`, `public_id`, `trade_topic_id`, `trade_intent_id` UNIQUE, `trade_kind`, `buyer_party_type`, `buyer_party_id`, `seller_party_type`, `seller_party_id`, `price_amount` [`numeric(20, 8)` 可空], `currency` [`varchar(3)` ISO 4217 可空], `is_negotiable` [`boolean`], `status` [`InProgress`|`CompletionPending`|`Completed`|`Cancelled`|`Expired`], `cancelled_by_role`, `cancelled_by_party_type`, `cancelled_by_party_id`, `cancel_reason`, `last_meaningful_activity_at`, `completed_at`, `closed_at`, `created_at`, `updated_at`)。
  - **价格快照与索引**：建单时从 `trade_details` 读取并验证精确价格与 ISO 4217 3 位字母币种（若 V1 历史面议帖 `price_amount` 缺失或非数字则存 `NULL` + `is_negotiable = true`），保留成单瞬间快照不受原帖后续变动影响。核心索引：`trade_transactions(trade_topic_id, status)`、`trade_transactions(buyer_party_type, buyer_party_id, status, updated_at)`、`trade_transactions(seller_party_type, seller_party_id, status, updated_at)`、`trade_transactions(status, last_meaningful_activity_at) WHERE status = 'InProgress'`。
- **附属追加表**（全量不可覆盖或物理删除）：
  - `trade_transaction_events`：全量主状态迁移审计（含前后状态、操作主体、操作人 `actor_account_id`、原因、幂等键 `command_id` UNIQUE）。
  - `trade_progress_updates`：可选追加进度备注，每次有效提交刷新 `last_meaningful_activity_at`（受可配置频控防续命）。
  - `trade_completion_claims`：每次 `InProgress → CompletionPending` 生成独立记录，含 `claimant_party_type/id`、`claimant_actor_account_id`、`status` (`Pending`|`Confirmed`|`Withdrawn`|`Rejected`|`TimedOut`)、`expires_at`、`response_reason`。**数据库强约束**：建部分唯一索引 `UNIQUE (transaction_id) WHERE status = 'Pending'` 确保同笔交易同时最多 1 条待确认声明，并在 `(status, expires_at) WHERE status = 'Pending'` 上建扫描索引；`Confirmed` 操作的 `actor_account_id` 与交易主体均禁止与发起方同人/同主体。
  - **`Suspended` 商家存量 `CompletionPending` 防死锁操作矩阵**：当商家处于 `Suspended` 状态且存量交易处于 `CompletionPending` 时：① 被暂停商家方禁止新增 `Progress Update`、发起/确认/撤回/退回完成声明或任何推进状态操作；② 未被暂停的对手方仍可查看完整历史，若对方为待确认方可执行 `Confirmed` 或必填原因 `Rejected`（退回至 `InProgress` 后即可单方取消），若对方为原声明方可执行 `Withdrawn`（撤回至 `InProgress` 后即可单方取消）；③ 若双方未操作直至确认窗口到期，超时 Worker **照常**将声明转为 `TimedOut` 并把交易安全退回 `InProgress`（不刷新 `last_meaningful_activity_at`），彻底消除任何状态卡死可能。
  - `trade_contact_disclosures`：按单笔交易记录的受控联系方式授权表（`transaction_id`, `discloser_party_type/id`, `discloser_actor_account_id`, `channel_type`, `contact_value`, `status` [`active`|`revoked`|`expired_hidden`], `revoked_at`, `created_at`）。交易进入终态后默认不再继续向外展示。
  - `trade_reviews` & `merchant_reputation_stats`：`trade_reviews` 上建 `(transaction_id, reviewer_party_type, reviewer_party_id)` 唯一约束，且服务层在同事务 `FOR UPDATE` 校验关联 `trade_transactions.status = 'Completed'` 并确保在评价截止窗内才允许写入；含 `rating` (`positive`|`neutral`|`negative`)、`comment`、`visibility_status` (`blind_pending`|`published`|`hidden`|`purged`)、`publish_at`（窗口期满由 Worker 扫描 `(visibility_status, publish_at) WHERE visibility_status = 'blind_pending'` 幂等自动公开）、`reply_text`（被评方至多追加 1 次回复）及 `weight_factor`（反刷权重）。

### 3.3 `legal` 模块
- **`legal_documents`** & **`legal_document_versions`**：按 `(document_id, version, locale)` 唯一索引且发布即只读；覆盖 8 项标准文档；含 `effective_at`, `is_major_revision`, `content_markdown`, `content_sha256`, `revision_summary`。
- **`legal_acceptances`** & **`consent_records`**：分离记录强制合同接受/隐私告知确认（`account_id`, `merchant_id`, `document_version_id`, `locale`, `acceptance_type`, `action_context`, `accepted_at`）与可撤回的可选分析/营销 Consent。
- **`jurisdiction_policies`**：按 ISO 3166-1 alpha-2 存储 `country_code`, `individual_merchant_enabled`, `business_merchant_enabled`, `restricted_trade_kinds`, `applicable_legal_jurisdiction`, `requires_manual_review`, **`privacy_request_sla_days`**（按地区可配置隐私请求法定响应期限，不在源码写死单一全球固定天数）。
- **`privacy_requests`** & **`privacy_export_jobs`** & **`retention_rules`**：流转 `Submitted → Verifying → Processing → Completed / RejectedWithReason`；导出任务生成隔离短时签名包，保留规则明确记录例外法律依据与期限。
  - **个人账号注销与存量交易闭合规则（事项 A — 完整 8 项原则）**：
    1. **四层状态严格区分**：系统明确区分 **账号停用/冻结（`frozen_for_deletion` / `muted` / `banned`，暂停新增业务能力与访问，不销毁审计与法定留存）**、**注销处理与去标识化（撤销全部活跃登录会话、清空邮箱/密码/OAuth 凭据、永久保留原用户名与历史别名防冒用）**、**假名化保留（公开界面匿名化作者展示，同时在内部以不可逆/内部主体引用维持交易历史双方完整性）** 与 **法定保留（依据适用法律或防欺诈要求留存必要的交易审计台账、同意存证与治理记录）**——绝不将“注销”等同于物理删除全部数据库行；
    2. **可提出注销且不被未完结个人交易永久阻断**：任何自然人用户均可发起账号注销请求；**绝不允许因存在 `InProgress` 或 `CompletionPending` 存量个人交易而永久阻止注销流程**；
    3. **受理即冻结新增业务与既有会话**：收到注销确认或进入注销处理后，立即冻结该账号全部新增发帖、发起/接受交易意向等业务操作，并吊销其全部现有活跃 Session；
    4. **绝不篡改现有交易**：注销流程**不自动取消（`Cancelled`）、不自动完成（`Completed`）或不篡改任何已有 `Trade Transaction` 的主状态或历史进度**；
    5. **依法保留必要审计与个人数据分类匿名化**：仅在具有适用法律依据（防欺诈、交易合规及双方历史完整性）时保留必要交易审计数据；对可删除的冗余直接个人资料（如绑定邮箱、密码哈希、OAuth 绑定、非保留私信联系方式展示权等）严格按政策执行删除或匿名化；
    6. **对手方低泄露中性通知**：仅向存量未完结交易的对手方发送必要的状态提示（如“交易参与方账号状态变更，平台未自动取消或改变现有交易记录”），**严禁向对手方泄露注销原因、个人身份信息或隐私请求细节**；
    7. **分离历史审计与资料删除**：原始 `actor_account_id` 的历史交易操作审计关系与个人资料删除策略分别独立处理，绝不因员工或个人注销而篡改历史经办人链条；
    8. **企业唯一 `Owner` 与个人商家衔接**：普通自助注销检测到仍为有效企业唯一在任 `Owner` 时，先返回 `409 LAST_MERCHANT_OWNER_CANNOT_DELETE` 引导移交 `Owner` 或办理商家主体退出（`Withdrawn`）；若用户走法定隐私删除通道且确实无法自助交接，则同样先冻结个人账号新增权限并吊销会话、关闭名下 `Active` 商家帖，再转由 `Admin` 执行受控解绑/失联接管（`owner-recovery`），绝不永久阻断法定注销权；个人商家则随注销同步进入 `Withdrawn`（若曾 `Suspended` 则保留 `suspended_blocked` 自然人防换号标记）。
  - **原邮箱失去白名单资格后的隐私请求闭合规则（事项 B — 完整 7 项原则）**：
    1. **禁止白名单外邮箱接收自动业务邮件**：任何情况下绝不为了方便交付隐私结果而突破 `Default Deny` 向白名单外邮箱自动发送系统邮件；
    2. **独立隐私请求入口**：提供无需登录的独立受控隐私请求提交与追踪入口；
    3. **充分身份核验**：受理与结果交付前必须完成充分的多维身份核验，防止越权套取他人导出包；
    4. **安全认证会话受保护下载优先**：优先通过用户有效认证会话（或既有绑定 GitHub OAuth 登录后的受限自救上下文）在隐私中心受保护下载通道（经二次鉴权与短时一次性签名链接）安全交付结果；
    5. **人工合规交付兜底**：确实无法使用在线安全会话渠道时，转入后台人工核验后的人工合规交付流程并全流程写审计；
    6. **换绑白名单邮箱必须重验**：用户如提供允许域内的新邮箱恢复账号或接收通知，必须对新邮箱完整履行验证流程；
    7. **全链路零绕过**：严禁通过 GitHub OAuth、邮件发送接口（路径 A/B）或 BullMQ Worker 绕过中央白名单。

### 3.4 数据库约束与并发控制六层分类规范（严禁混淆工具边界）

> **明确技术边界**：PostgreSQL 原生单表 `CHECK` 约束**仅能校验同一行内的标量与逻辑表达式，严禁宣称普通 `CHECK` 约束可以验证跨表或跨行聚合关系**。所有业务不变量必须按以下 6 层机制精确落位：

| 约束层级 | 适用机制与 PostgreSQL 实现 | HelloPit V2 具体落位实例 |
| :--- | :--- | :--- |
| **L1. 单行 `CHECK` 约束** | 同表同行字段非负、枚举、非自指校验（大表先 `ADD CONSTRAINT ... CHECK (...) NOT VALID`，随后在独立阶段 B `VALIDATE CONSTRAINT`） | • `topics`：`(author_party_type = 'member' AND merchant_id IS NULL) OR (author_party_type = 'merchant' AND merchant_id IS NOT NULL)`<br>• `trade_intents` / `trade_transactions`：`NOT (buyer_party_type = seller_party_type AND buyer_party_id = seller_party_id)`<br>• `trade_transactions`：金额非负校验 `price_amount IS NULL OR price_amount >= 0` |
| **L2. 全局唯一索引** | `UNIQUE INDEX` 防止全表维度重复与一对一关系破坏 | • `trade_transactions(trade_intent_id)`（一意向至多一单）<br>• `trade_reviews(transaction_id, reviewer_party_type, reviewer_party_id)`（每方一评）<br>• `individual_merchant_identities(natural_person_fingerprint_hash, hmac_key_version)` & `(provider_name, provider_subject_token)`<br>• `legal_document_versions(document_id, version, locale)`<br>• `email_domain_allowlist(normalized_domain)`、`trade_transaction_events(command_id)` |
| **L3. 部分唯一索引** | `CREATE UNIQUE INDEX ... WHERE <predicate>` 强制有条件排他性（状态槽位互斥） | • `trade_intents(trade_topic_id, requester_party_type, requester_party_id) WHERE status = 'Pending'`<br>• `trade_intents(transaction_id) WHERE transaction_id IS NOT NULL`<br>• `trade_completion_claims(transaction_id) WHERE status = 'Pending'` |
| **L4. 跨表事务级校验** | 在单一 ACID 数据库事务内读取并锁定相关表，执行跨聚合业务规则判定 | • 接受 `Trade Intent` 前经 `discussion` 校验 `topics.status = 'active'` 与 `trade_details.trade_status = 'Active'`<br>• 4 层防自买自卖矩阵跨 `merchant_memberships` 与 `individual_merchant_identities` 校验<br>• 禁止同一 `Actor Member` 双边操作或确认完成<br>• 检查 `Completed`-only 才允许写 `trade_reviews`、`Verified` 才允许商家发帖/接单、Individual Merchant 仅限 1 名本人成员且 `active` 企业至少保留 1 名 `Owner` |
| **L5. 行锁、条件更新与锁序** | `SELECT ... FOR UPDATE` + 乐观条件 `WHERE status = 'Pending'` + 固定锁序 + 幂等表 | • 全局固定跨表锁序：`topics → trade_details → trade_intents → trade_transactions → trade_completion_claims`（消除 `40P01` 死锁）<br>• 并发接受/撤回/取消/过期均用条件 `UPDATE ... WHERE status = ... RETURNING`<br>• `outbox_events(idempotency_key)` 与 `processed_jobs(job_key)` |
| **L6. 必要数据库触发器** | 仅用于**追加表防篡改物理保护**及跨行兜底防御，不承载复杂业务流程 | • 对 `moderation_logs`、`merchant_status_history`、`trade_intent_events`、`trade_transaction_events`、`email_domain_allowlist_audits`、`legal_document_versions`（发布后）施加 `BEFORE UPDATE OR DELETE` 阻止篡改触发器<br>• 对 `merchant_memberships` 施加事务级 `CONSTRAINT TRIGGER`（`DEFERRABLE INITIALLY DEFERRED`）作为兜底防并发操作同时撤销企业最后一名活跃 `Owner` |

---

## 4. 关键领域事件（Outbox 投递 + 含明文 Token 直发边界）

除**包含一次性明文安全 Token** 的即时认证邮件走 `EmailDispatchPort` 内存直发网关（严禁把明文 Token 写进 `outbox_events`）外，全部跨模块协同与领域通知必须在同一 PostgreSQL 事务内写入 `outbox_events`（完全对齐 `EMAIL-EVENT-MATRIX.md` 与 `V1` 兼容事件 `notification.reply_created` / `notification.upvote_received`）：
- `discussion.trade_topic.left_active.v1` → `marketplace` 将相关 Topic 下全部 `Pending` `Trade Intent` 置为 `ClosedByTopic`；`notification` 发通知并路由 `marketplace.intent.closed_by_topic.v1`（模板 `trade.intent_closed_by_topic`）。
- `discussion.trade_topic.disputed.v1` → `marketplace` 向该 Topic 下未完结 `Trade Transaction` 双方发送站内警示并路由 `trade.topic_disputed_warning` 警示邮件。
- `merchant.status.changed.v1`（含 `merchant.status.expired.v1` / `merchant.status.withdrawn.v1` / `merchant.status.suspended.v1` 语义动作）→ 当变为 `Expired`/`Withdrawn` 时通知 `discussion` 关闭其名下 `Active` `Trade Topic`；当变为 `Suspended` 时触发 `merchant.suspended.tx_warning.v1` 向存量未完结交易对手方推送风险警示通知与 `trade.merchant_suspended_warning` 邮件；并对应发送商家状态邮件。
- `merchant.application.*` / `merchant.verification.*` / `merchant.member.*` / `merchant.ownership_transfer.*`（全部带 `.v1` 版本后缀）→ `notification` 路由至 `EMAIL-EVENT-MATRIX.md` 对应商家类强制模板。
- `marketplace.intent.created.v1` / `.accepted.v1` / `.declined.v1` / `.withdrawn.v1` / `.expired.v1` / `.closed_by_topic.v1`、 `marketplace.progress.created.v1`、`marketplace.contact.disclosed.v1`、`marketplace.completion.claimed.v1` / `.withdrawn.v1` / `.rejected.v1` / `.timed_out.v1`、`marketplace.transaction.completed.v1` / `.cancelled.v1` / `.expired.v1`、`marketplace.review.invited.v1` / `.published_or_replied.v1` → `notification` 按分类检查白名单、抑制表与偏好后发送。
- `moderation.report.*` / `moderation.governance.notified.v1` / `legal.policy.*` / `legal.privacy_request.*` / `legal.privacy_export.*` / `legal.account_deletion.completed.v1` / `identity.account.deleted.v1` / `identity.password.changed.v1` / `identity.email_change.completed.v1` / `identity.oauth_github.*` → `notification` 按集中目录投递。
