# HelloPit V2 交付计划

> 状态：Draft for review  
> 原则：先规格与架构，再分域实现；每个阶段独立验收；不直接向 main 写入功能代码，不部署生产。

## 1. 总体阶段

### Phase 0 — 规格冻结与基础准备
- 评审 PRD、领域模型、权限矩阵和 ADR-0008 至 ADR-0016。
- 确认首发地区、首发语言、年龄门槛、数据保留期限和商家核验路径。
- 创建 V2 分支和 issue map。
- 为新模块建立目录、Schema、Service、API 和边界检查计划。
- 确认私有证据存储、加密、审计和清理策略。
- Exit：所有 P0 决策有明确 owner；无未解决的架构冲突。

### Phase 1 — 全球化基础与 Legal Center
- i18n 基础、locale negotiation、用户语言偏好。
- UTC + IANA timezone 显示与业务日期服务。
- 法律文件、版本、发布、生效、接受记录。
- Privacy Request 和 RetentionRule。
- Footer Legal Center 与必要的注册/商家流程确认。
- Exit：语言回退、版本接受、重新接受、隐私请求和删除例外集成测试通过。

### Phase 2 — Merchant
- Merchant / Membership / Application / VerificationCase。
- 个人与企业不同申请字段。
- 私有 Evidence 存储、加密、访问审计和保留。
- Admin 审核、补件、拒绝、申诉、暂停、续期。
- Merchant public profile 与徽章说明。
- Exit：未审核商家不能获得认证徽章；越权读取材料为 403/404；审计完整。

### Phase 3 — Marketplace Transaction
- Trade Topic 与 Trade Transaction 分离。
- Buyer / Seller 参与方、请求与接受。
- Transaction 状态机、双边完成确认、取消、过期。
- 交易专属 Messaging（若首发范围批准）。
- Trade Review。
- Transaction Dispute、Evidence、Moderation Case 和 Appeal。
- Exit：状态机、并发、权限、双方确认、重复评价和纠纷访问测试通过；无支付/托管字段和行为。

### Phase 4 — Campaign & Giveaway
- Campaign、RuleVersion、Prize、Entry、DrawSnapshot、DrawRecord、Winner、Claim。
- 免费报名、资格、地区开关、防重复和防刷。
- 可验证抽奖、结果公示和奖品领取。
- 法律规则审查与活动后台。
- Exit：名单快照不可变、抽奖可审计、重复报名防护和地区禁用测试通过。

### Phase 5 — Link Safety & Link Directory
- 服务端签名跳转令牌。
- 中间页、目标规范化、风险规则、举报与阻断。
- LinkSubmission、DirectoryListing、Partner、Sponsor。
- 隔离的链接健康检测 Worker 和 SSRF 专项测试。
- Exit：无任意 URL 跳转、无内网探测、重定向逐跳验证、商业披露可见。

### Phase 6 — Engagement / Community Safety / Admin hardening
- 本地日期签到、连续签到和日历。
- Member Block 与通知偏好。
- 举报、案件、申诉统一入口。
- Admin Console 权限分离和跨模块审计。
- Exit：防刷、越权、误封申诉和管理审计测试通过。

### Phase 7 — 发布准备
- 全量安全审查、隐私评审、渗透测试和可访问性检查。
- V1 数据副本迁移演练、回滚演练、备份恢复演练。
- 多地区功能开关和逐步放量。
- 运营手册、支持流程、法律文本和应急联系人准备。
- Exit：P0/P1 问题清零；明确发布审批；未经授权不得部署生产。

## 2. 依赖关系

~~~mermaid
flowchart TD
 A["Phase 0: Spec / ADR review"] --> B["Phase 1: i18n + Legal + Privacy"]
 B --> C["Phase 2: Merchant"]
 B --> D["Phase 3: Marketplace"]
 C --> D
 D --> E["Messaging / Disputes / Reviews"]
 B --> F["Phase 4: Campaign"]
 B --> G["Phase 5: Link Safety + Directory"]
 D --> H["Phase 6: Moderation / Admin hardening"]
 E --> H
 F --> H
 G --> H
 H --> I["Phase 7: Release gates"]
~~~

注：Merchant 与 Marketplace 可以并行开发基础部分，但 Merchant 关联交易发布和商家徽章之前必须完成 Merchant 核验权限；Campaign 和 Directory 在地区规则与 Legal 基础未完成前不得公开启用。

## 3. 数据迁移策略

- 保留 V1 表和既有业务语义。
- 新增独立 Schema：Legal、Merchant、Marketplace、Messaging、Campaign、LinkSafety、LinkDirectory。
- 新增外键优先使用 V1 public ID / 内部关联 ID 的明确映射；避免跨模块直接 ORM 访问。
- 既有 TradeDetails 继续表示公开 Trade Topic；不将旧 Trade Topic 自动转换成 Trade Transaction。
- 不生成虚假的历史 Buyer、Seller、Completed、Review 或 Merchant Verification。
- 既有 Credit Ledger 不迁移到任何货币账户。
- 先部署兼容读路径，再启用写路径；功能开关按地区/用户群控制。
- Migration 应先增加列/表和索引，完成回填后再切换读路径；删除旧结构需独立 ADR 和后续版本。
- 所有回填脚本具备 dry-run、批次、断点续跑、行数校验和恢复方案。

## 4. 测试策略

- Unit：状态机、规则解析、URL 规范化、时区业务日期、抽奖资格和结果验证。
- Integration：真实 PostgreSQL + Redis；验证唯一约束、事务、Outbox、Worker 幂等。
- HTTP：真实 Next.js 运行时，验证 Session、CSRF、缓存头、权限和错误契约。
- Security：越权、IDOR、SSRF、Open Redirect、XSS、CSRF、文件访问、敏感信息泄漏、重复抽奖和伪造参与者。
- E2E：Visitor / Unverified / Member / Merchant Owner / Merchant Staff / Moderator / Admin 关键流程；桌面和移动端。
- Load：商家目录、活动报名高峰、抽奖快照、外链跳转和 Worker 队列。
- Privacy：导出、删除、保留例外、证据访问审计和日志脱敏。
- Recovery：数据库恢复、Worker 重放、Outbox 补偿、feature flag 紧急关闭。

## 5. 回滚与发布纪律

- 每个新领域模块均有独立 feature flag。
- 关闭功能不删除业务记录；保留安全只读与申诉访问能力。
- 不回滚已发布法律版本的历史记录；修正通过新版本发布。
- 抽奖结果一旦正式公布不可静默重抽；如需更正必须公开说明并保留旧结果。
- 交易、评价和纠纷数据不可因功能下线而丢失。
- 外链安全故障时采取 fail-closed 或安全提示，不退化为任意直接跳转。
- 不进行自动生产部署；生产发布需要单独明确授权。
