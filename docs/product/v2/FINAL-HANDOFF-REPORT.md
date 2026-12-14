# HelloPit V2 最终规格收口与工程交付总报告（FINAL-HANDOFF-REPORT）

> **发布判定结论**：**`READY WITH CONFIGURATION GATES`**  
> **判定含义**：HelloPit V2 的产品边界（Q1–Q17 + 三项全局专项）、领域模型与状态机、11 模块无环 DAG 架构、邮件与白名单治理、安全与法务流程、以及基于 V1 真实代码库的兼容迁移方案与 20 个工程切片（`V2-T01`–`V2-T20`）已全部定案且内部完全一致，**可直接按 `V2-T01`–`V2-T20` 启动分阶段工程实施**；但在正式开放公网生产流量前，必须严格满足 [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md) 所列部署配置门禁、首次白名单受控初始化及执业法务审定正文的签发条件。

---

## 1. 最终产品范围

### 1.1 正式纳入 V2 四大核心主干
1. **全球化与地区准入基础（Q1, Q13, Q14）**：集中式双语基础设施（`zh-CN` 为全站默认及唯一缺失回退语言，`en` 可选切换，采用**整封邮件/模块级安全回退**防混合语种），保留 V1 无语言前缀永久 URL；全库 UTC 存储 + 用户 IANA 时区格式化；精确交易数值 + ISO 4217 原始货币（无汇率换算）；UGC 原文不自动翻译；ISO 3166-1 alpha-2 四类地区字段分离的 `Jurisdiction Feature Gate`。
2. **个人商家与企业商家体系（Q2, Q8, Q12）**：`Individual Merchant`（跨账号单自然人 `1:1` 绑定、KMS Keyed HMAC/服务商稳定主体令牌去重、`Suspended` 防换号、无团队）与 `Business Merchant`（`Owner` / `Trade Manager` / `Editor` 三层最小权限、撤权即生效保留历史、转移原子降级与最后 `Owner` 失联恢复）；`Trust Level`、`Merchant Verification`、`Merchant Reputation` 三维严格正交；`TL3+` 个人 与 `Verified Merchant` 双轨发 `Trade Topic`；独立公开商家主页与精确事实核验徽章；私有加密敏件分区与非永久原件留存。
3. **轻量交易过程管理与评价/举报闭环（Q3–Q7, Q9–Q11）**：覆盖 `sell` / `service` / `buy`（排除 `deal`），`Trade Topic 1:N Trade Transaction`；`Trade Party` / `Actor Member` / `Trade Role` 三元分离；独立 **`Trade Intent`**（`Pending` → 5 不可逆终态，主体级 `Pending` 唯一，接受同事务建单）与五态 **`Trade Transaction`**（`InProgress` / `CompletionPending` / `Completed` / `Cancelled` / `Expired`）；`InProgress` 单笔授权联系方式交换与追加式自述 `Progress Update`（无站内聊天模块）；复用 V1 `Moderation` 交易异常举报（不做仲裁、不设交易 `Disputed` 态、不重开 `Completed`）；仅限 `Completed` 的双盲双向 `Trade Review` 与防刷 `Merchant Reputation`。
4. **完整法律政策、隐私请求与邮件治理体系（Q1, Q15, Q16, 专项 9.1–9.11）**：8 份不可变版本化法律文档与三级显式同意（含 `409 LEGAL_ACCEPTANCE_REQUIRED` 精确拦截与放行清单）；标准化隐私请求（含**事项 A 个人账号注销与存量交易闭合规则**及**事项 B 原邮箱失白名单后隐私交付规则**）；63 项业务场景（62 唯一模板 ID）多语种双格式邮件目录、偏好中心与 RFC 8058 一键退订；全站唯一事实源的中央邮箱域名白名单（`EMPTY_ALLOWLIST → DENY`）。

### 1.2 明确排除项（严禁私自建表或偷塞开发）
- Giveaway / Lottery 抽奖系统、友情链接与赞助目录、品牌外链跳转中间页（保留 V1 Markdown 外链安全）、Member Block（保留 V1 单帖 `Ignore`）、签到机制升级；
- 独立站内聊天 / Messaging 模块（全站私信、实时聊天、已读回执、私有聊天附件）；
- 交易纠纷私有证据附件系统、线上资金/履约仲裁、站内支付/托管/钱包/提现/结算及平台担保；
- 入站邮件处理（Inbound Email）、自动汇率转换、UGC 自动机器翻译及 ByteMoot 数据导入。

---

## 2. Q1–Q17 决策覆盖情况

经第一轮编制、第二轮 [SPEC-CONSISTENCY-AUDIT.md](./SPEC-CONSISTENCY-AUDIT.md) 交叉核验与本轮终审收口：**Q1–Q17 全部产品决策以及三项全局补充专项（简体中文默认及回退、63 项邮件模板与 RFC 8058 退订、全站中央邮箱域名白名单）100% 保持原定正式结论**，无一推翻、篡改或遗漏；所有追溯矩阵见 [DELIVERY-PLAN.md 第 5 节](./DELIVERY-PLAN.md)。

---

## 3. 正式 ADR 清单

- **V1 冻结基线（完全延续生效，零修改）**：
  - [ADR-0001](../../adr/0001-modular-monolith-self-hosted-docker.md) – [ADR-0007](../../adr/0007-stateful-sessions-and-mandatory-email-verification.md)
- **V2 新增基线 ADR（共 8 份，已定案）**：
  1. [ADR-0008](../../adr/0008-globalization-zh-cn-default-and-jurisdiction-gates.md)：全球化基础架构——简体中文默认回退、本地化与地区准入控制
  2. [ADR-0009](../../adr/0009-legal-policy-versioning-and-privacy-requests.md)：法律政策不可变版本化、分级同意与隐私请求保留边界
  3. [ADR-0010](../../adr/0010-merchant-identity-dual-track-eligibility-and-roles.md)：Merchant 主体建模、正交双轨准入与三层最小权限团队模型
  4. [ADR-0011](../../adr/0011-trade-intent-and-transaction-lifecycle-with-party-separation.md)：Trade Intent 与 Trade Transaction 双实体分离、主体防重与五态生命周期
  5. [ADR-0012](../../adr/0012-controlled-contact-exchange-without-messaging-module.md)：V2 暂缓站内聊天，实行单笔交易专属受控联系方式交换与进度备注
  6. [ADR-0013](../../adr/0013-transaction-anomaly-reports-and-blind-trade-reviews.md)：交易异常举报（仅限社区治理）与 Completed 交易双盲双向评价
  7. [ADR-0014](../../adr/0014-centralized-email-templates-unsubscribe-and-domain-allowlist.md)：集中式多语种邮件模板、RFC 8058 退订体系与全站邮箱域名白名单
  8. [ADR-0015](../../adr/0015-v2-modular-boundaries-and-v1-api-compatibility.md)：V2 模块边界扩展、既有模块增补与 `/api/v1` 向后兼容

---

## 4. 完整文档目录

- 领域术语表：[GLOSSARY.md](../../../GLOSSARY.md)
- V2 总索引导航：[README.md](./README.md)
- 产品需求规格：[PRD.md](./PRD.md)
- 领域模型与数据结构：[DOMAIN-MODEL.md](./DOMAIN-MODEL.md)
- API 与多维权限契约：[API-AND-PERMISSIONS.md](./API-AND-PERMISSIONS.md)
- 邮件模板与退订目录：[EMAIL-TEMPLATE-CATALOG.md](./EMAIL-TEMPLATE-CATALOG.md)
- 邮件事件路由与治理：[EMAIL-EVENT-MATRIX.md](./EMAIL-EVENT-MATRIX.md)
- 中央邮箱域名白名单：[EMAIL-DOMAIN-ALLOWLIST.md](./EMAIL-DOMAIN-ALLOWLIST.md)
- 风险登记册与发布门禁：[RISK-REGISTER.md](./RISK-REGISTER.md)
- 工程交付与任务矩阵：[DELIVERY-PLAN.md](./DELIVERY-PLAN.md)
- 正式部署配置清单与引导 Runbook：[DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md)
- 第二轮独立规格审计报告：[SPEC-CONSISTENCY-AUDIT.md](./SPEC-CONSISTENCY-AUDIT.md)
- 本最终交付总报告：[FINAL-HANDOFF-REPORT.md](./FINAL-HANDOFF-REPORT.md)

---

## 5. 领域模型及状态机

- **Merchant 经营态与申请流分离**：申请态 `Draft → Submitted → UnderReview ↔ NeedsInformation → Verified / Rejected`；经营态 `Verified` / `Expired` / `Withdrawn` / `Suspended`。其中 `Expired` / `Withdrawn` 关公开新业务但**保护存量交易**；`Suspended` 冻结商家推进（含 `CompletionPending` 4 项防死锁）并向对手方告警。
- **Trade Intent 状态机**：`Pending`（同 `Trade Party` 同 Topic 至多 1 条）→ `Accepted`（同事务原子创建交易）/ `Declined` / `Withdrawn` / `Expired` / `ClosedByTopic`（五态全不可逆）。
- **Trade Transaction 五态**：`InProgress`（建单即入）↔ `CompletionPending`（`trade_completion_claims` 单 `Pending` 唯一，禁同 `Actor Member` 双签，撤回/退回/超时回 `InProgress`）→ `Completed`（双方显式确认，可进双盲评价）/ `Cancelled`（仅 `InProgress` 单方必填原因终止）/ `Expired`（基于 `last_meaningful_activity_at` 无活动超时）。
- **数据库约束六层分类（L1–L6）**：严格划分单行 `CHECK`、全局唯一索引、部分唯一索引、跨表事务校验、全局固定锁序（`topics → trade_details → trade_intents → trade_transactions → trade_completion_claims`）与防篡改/兜底触发器（详载于 [DOMAIN-MODEL.md 第 3.4 节](./DOMAIN-MODEL.md)）。

---

## 6. 11 个模块的职责和依赖关系

- **V1 保留/微扩 8 模块**：`identity`（偏好与中央邮箱白名单唯一事实源）、`taxonomy`、`discussion`（`author_party_type`/`merchant_id`、商家授权接管原帖及事务锁定协调）、`engagement`、`notification`（集中模板+直发网关+偏好/退订/退信抑制）、`moderation`（`target_type` 扩至 `varchar(32)` 支持 `trade_transaction`）、`media`（与商家私有敏件桶隔离）、`search`（公开商家增量检索）。
- **V2 新增 3 模块**：`merchant`、`marketplace`、`legal`。
- **有向无环 DAG 分层与破环**：`L0 shared (含 EmailDispatchPort) → L1 (identity, taxonomy, legal) → L2 (merchant, media, moderation, discussion, engagement, notification, search) → L3 (marketplace)`；`identity` 通过 `EmailDispatchPort` 委托 `notification` 内存直发认证邮件，逆向业务联动全走事务 `outbox_events` + Worker，100% 写入 `eslint.config.mjs` 静态守卫。

---

## 7. 邮件模板和事件覆盖情况

- **全量覆盖 63 项场景 / 62 个唯一集中模板 ID**：全部完成变量定义、分类（`mandatory` vs `community_activity` / `trade_updates` / `product_updates`）、**整封模板级 `zh-CN` 回退**与双格式渲染契约。
- **双路径与 Token 六要素**：路径 A（含一次性明文 Token 认证直发，**数据库只存 SHA-256 哈希、明文仅存内存、禁入 `outbox_events`/日志/Tracing/分析且 URL 脱敏、失败作废重签发、原子防重放与 TTL**）；路径 B（`outbox_events` + Worker 三重 Pre-Send Gate：白名单/偏好/硬退信与投诉抑制 `email_suppressions`，**命中拦截写 `email_deliveries` 终态并正常结束 Job，严禁重试或入 `dead_letter`**）。
- **`SmtpMailAdapter` 真实修补落位**：已在 `V2-T07` 明确补齐 `headers`、`multipart/alternative`、`Date`、`Message-ID` 域名、`MAIL_EHLO_DOMAIN`、CRLF 注入剥离与 998 行长编码限制。
- **63/63 任务与验收映射**：已逐项落位 [DELIVERY-PLAN.md 第 3.2 节](./DELIVERY-PLAN.md)，包括明确由 `V2-T08` 承接 V1 既有社区事件（#60–63）的邮件化改造与退订拦截。

---

## 8. 邮箱域名白名单实施规范

- **中央唯一事实源 + Default Deny**：`email_domain_allowlist` 为全站唯一事实源（不建 `accounts.email_domain_status` 持久化列），`EMPTY_ALLOWLIST → DENY`；统一 IDNA（UTS #46 `domainToASCII`）+ 去单个尾随根点 + ASCII 小写精确匹配，拦截 `notgmail.com`、子域隐式继承、IP 字面量与空标签。
- **平台发件域隔离与无入站邮件**：平台 `MAIL_FROM` / `MAIL_EHLO_DOMAIN` 与用户收件白名单彻底隔离；入站邮件不在 V2 范围。
- **全 15 触点与防绕过**：涵盖注册、登录、验证、重发、改密（先验白名单防枚举）、换绑、GitHub OAuth 三路径（禁非白名单域首次建号、禁 `provider_email` 发信、被移出域 OAuth 登录仅限受限自救上下文）、企业邀请、Owner 转移与全站业务发信；**Admin 不得通过普通用户接口绕过，后台禁止删空（`409 ALLOWLIST_CANNOT_BE_EMPTIED`）**；首次上线通过受控运维 CLI `bootstrap-allowlist` 安全写入初始允许域名。

---

## 9. 法律政策与隐私处理

- **8 份不可变文档与三级同意**：覆盖 `ToS`、`Privacy Policy`、`AUP`、`Merchant Terms`、`Trade Disclaimer`、`IP / Copyright Policy`、`Content Reporting Policy`、`Cookie Policy`；`Major Revision` 触发 `409 LEGAL_ACCEPTANCE_REQUIRED`（精准放行公开阅读、登出、退订、隐私请求及账号注销）。注：规格文档不构成已经执业律师审定的正式法务正文。
- **隐私导出过滤与两项闭合决策**：
  - 导出包强制剥离第三方私密联系方式、审核笔记、他人证照与风控内参；
  - **个人注销与存量交易（事项 A）**：区分停用、注销去标识化、假名化与法定保留四态，**不因个人未完结交易永久阻断注销**，受理即冻结新业务与会话、**不改存量交易**、发低泄露中性提示、保留原始 `Actor Member` 审计；企业唯一 `Owner` 自助返 `409`，法定隐私通道走冻结后 `Admin` 受控接管；
  - **失白名单隐私请求（事项 B）**：提供独立入口并核验身份，**优先在安全认证会话内受保护下载**，无在线渠道走**人工合规交付**，换绑允许域须重验，**绝不破例向白名单外自动发信或借 OAuth/Worker 绕过**。

---

## 10. 数据库迁移策略

基于对 `src/shared/db/migrate.ts` 与 `drizzle-orm@0.44.7`（`PgDialect.migrate()`）源码的实际核验：
- 确认 Drizzle 默认将所有 `drizzle/*.sql` 裹在**单一事务**执行，原生不支持 `CREATE INDEX CONCURRENTLY`。
- 因此 **`V2-T01` 正式升级 `migrate.ts` 为同一 Advisory Lock（`88420191`）下的两阶段运行器**：阶段 A 执行设 `lock_timeout` 的事务安全 DDL（含 `ADD COLUMN ... DEFAULT`、`varchar(32)` 扩宽、`CHECK ... NOT VALID`）；阶段 B 在提交后用裸 `pg.Client` autocommit 并发执行 `CREATE INDEX CONCURRENTLY` 与 `VALIDATE CONSTRAINT`（配 `drizzle_online_migrations` 幂等追踪及 `pg_index.indisvalid` 中断自愈清理）。
- 全量遵循 `Expand-Contract` 只增不删、双版本前向/后向兼容回滚原则。

---

## 11. `V2-T01`–`V2-T20` 任务清单

全部 **7 个 Milestones / 20 个开发切片**（分 6 个并行波次）的依赖 DAG、DB 迁移、API/前端/权限/邮件、安全渗透、Playwright E2E、V1 全量回归（49 Vitest + 5 Playwright E2E）及部署回滚标准已完整定稿于 [DELIVERY-PLAN.md 第 3 节](./DELIVERY-PLAN.md)。

---

## 12. 部署配置清单

全部 16 组尚未锁定具体业务阈值/外部供应商/地区/白名单的参数已统一收录于 [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md)，逐项标明类型、默认空值策略、配置来源、安全边界、审计要求与上线强阻断门禁，并附带 `bootstrap-allowlist` 首次上线防自我锁死 Runbook。

---

## 13. 已解决问题（贯穿 R2 审计与 R3 收口）

1. **第二轮 10 P0 + 11 P1 + 2 P2 全部闭环**：含取消 `accounts.email_domain_status` 双源漂移、修正跨模块锁序防死锁、补齐 4 层防自买自卖、补齐双路径邮件禁明文 Token 入 Outbox、拦截态正常结束 Job 防入死信、隔离 `MAIL_FROM` 发件域与排除入站邮件、封堵 OAuth/密码重置绕过、扩宽 `moderation` 三表 `target_type` 及 `Suspended` 商家 `CompletionPending` 4 项防死锁。
2. **第三轮深度实证与两项待定闭合**：核实 `drizzle-orm@0.44.7` 事务包装行为并落地两阶段迁移器方案；彻底闭合“个人注销与存量交易”及“失白名单邮箱隐私请求”规则；确立数据库约束 L1–L6、身份 HMAC 7 要素、邮件 Token 6 要素、首次部署 `bootstrap-allowlist` 引导与 63/63 邮件场景全映射。

---

## 14. 尚待审批的真正业务决策（非工程阻塞，仅属配置/法务门禁）

本阶段**已不存在产品逻辑或技术架构未决分歧**；进入正式公网运营前唯一尚待产品/法务拍板注入的是**配置与法务文本内容**（即 [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md) 第 2 节各条目）：
1. 首发开放国家/地区（ISO 3166-1 alpha-2）、最低年龄门槛及各地区 `privacy_request_sla_days`；
2. 生产首批允许邮箱域名列表（用于首次部署运行 `bootstrap-allowlist`）；
3. 经过执业律师审定签署的 8 份正式法律文档中文/英文正文与具体 `retention_rules` 留存天数；
4. 实名/企业 KYC 第三方供应商选型及各时间窗口/频控/反刷权重的正式运营数值。

---

## 15. 工程实施前置条件与最终判定

### 工程实施前置条件
1. 产品负责人批准按 [DELIVERY-PLAN.md 第 4 节](./DELIVERY-PLAN.md) 处置既有 GitHub 草案（更新/关闭重构 PR `#43`、Epic `#24` 与草案 Issues `#25–#42`，并建入 `V2-T01`–`V2-T20` 正式任务）；
2. 确认采用 `main` 既定构建测试基线（`pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e`）作为每个切片的验收底线；
3. 各业务切片开发期间不得在源码硬编码第 14 节列出的可配置数值，测试环境统一使用配置注入与隔离测试域名/KMS 测试密钥验证。

### 最终判定：**`READY WITH CONFIGURATION GATES`**
- **为何不是 `NOT READY`**：V2 全套核心产品边界、并发安全、跨模块 DAG 隔离、真实 Drizzle 迁移兼容方案、邮件/白名单安全链路及 63 场景与 20 切片覆盖率已 100% 闭合，**无任何逻辑矛盾或架构阻断项**。
- **为何不是无条件 `READY FOR ENGINEERING`（标为 `READY WITH CONFIGURATION GATES`）**：研发团队**今天即可按 `V2-T01`–`V2-T20` 顺序启动工程开发与自动化测试**；但在开放各对应生产功能及放行公网流量前，必须通过 [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md) 规定的配置填充、法务正文发布与 `bootstrap-allowlist` 上线门禁校验。
