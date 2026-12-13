# HelloPit V2 API 与权限契约

> 状态：Draft for review  
> 原则：保留 V1 REST 契约；所有新写操作服务端授权；不因页面隐藏按钮而视为安全控制。

## 1. API 版本策略

- 现有 /api/v1 保持兼容。
- V2 产品发布不自动创建 /api/v2。
- 对既有资源的向后兼容新增字段可继续使用 /api/v1。
- 只有无法兼容的请求/响应语义变更才新增 API major version。
- 新增领域资源先采用仓库现有 /api/v1 REST JSON 风格，后续如需外部客户端再评估独立版本。
- 所有输入使用 Zod 或仓库既有 Schema 校验；公开 ID 与内部数据库 ID 分离。

## 2. 权限原则

| 操作主体 | 公开读取 | Member 操作 | 私有交易数据 | 商家管理 | 审核/治理 |
|---|---|---|---|---|---|
| Visitor | 允许 | 禁止 | 禁止 | 禁止 | 禁止 |
| Unverified | 按 Visitor | 禁止 | 禁止 | 禁止 | 禁止 |
| Member | 允许 | 按 TL / 状态 | 仅本人参与交易 | 仅成员授权 | 举报 |
| Buyer / Seller | 允许 | 按交易参与方 | 仅该 Transaction | 无额外商家权限 | 提交案件/证据 |
| Merchant Owner | 允许 | 按 TL | 仅本人参与交易 | 完整管理所属 Merchant | 申请/申诉 |
| Merchant Admin | 允许 | 按 TL | 不自动获得交易数据 | 受限管理 | 不可改 Owner / 法律主体 |
| Merchant Editor | 允许 | 按 TL | 不自动获得交易数据 | 仅资料/内容编辑 | 不可审核自己 |
| Moderator | 允许 | 按治理授权 | 仅被授权案件必要信息 | 仅审核任务范围 | 按 Node / 全站范围 |
| Admin | 允许 | 全局管理 | 按职责和审计读取 | 全局管理 | 全局管理 |

Trust Level、Merchant Membership、Merchant Verification 和 Moderator Scope 是不同授权维度。禁止通过单个 role 字段混合表达。

## 3. 建议 API 资源

以下为资源边界建议，不代表本次已经实现。

### Legal
- GET /api/v1/legal/documents
- GET /api/v1/legal/documents/{slug}/versions/{version}
- POST /api/v1/legal/acceptances（注册期可由未激活 Account 在受限注册上下文中提交）
- POST /api/v1/legal/privacy-requests
- GET /api/v1/legal/privacy-requests
- POST /api/v1/legal/privacy-requests/{id}/messages

### Merchant
- POST /api/v1/merchants
- GET /api/v1/merchants/{publicId}
- PATCH /api/v1/merchants/{publicId}
- POST /api/v1/merchants/{publicId}/applications
- POST /api/v1/merchants/{publicId}/evidence
- GET /api/v1/merchants/{publicId}/members
- POST /api/v1/merchants/{publicId}/members
- POST /api/v1/merchants/{publicId}/ownership-transfer
- POST /api/v1/merchants/{publicId}/appeals

### Marketplace
- POST /api/v1/trade-topics/{topicId}/transactions
- GET /api/v1/transactions/{transactionId}
- POST /api/v1/transactions/{transactionId}/accept
- POST /api/v1/transactions/{transactionId}/decline
- POST /api/v1/transactions/{transactionId}/start
- POST /api/v1/transactions/{transactionId}/completion
- POST /api/v1/transactions/{transactionId}/confirm-completion
- POST /api/v1/transactions/{transactionId}/cancel
- POST /api/v1/transactions/{transactionId}/disputes
- POST /api/v1/transactions/{transactionId}/reviews

### Messaging
- GET /api/v1/transactions/{transactionId}/conversation
- POST /api/v1/transactions/{transactionId}/messages
- POST /api/v1/messages/{messageId}/reports

### Campaign
- GET /api/v1/campaigns
- GET /api/v1/campaigns/{publicId}
- POST /api/v1/campaigns/{publicId}/entries
- DELETE /api/v1/campaigns/{publicId}/entries/{entryId}
- GET /api/v1/campaigns/{publicId}/results

### Link Safety / Directory
- GET /out/{signedToken}：只渲染外链中间页，不自动跳转
- POST /out/{signedToken}/continue：用户明确点击继续后再次校验签名/策略并执行 302 跳转
- POST /api/v1/outbound-reports
- POST /api/v1/link-submissions
- GET /api/v1/link-directory
- GET /api/v1/link-directory/{slug}

### Moderation / Admin
- GET /api/v1/admin/legal/*
- GET /api/v1/admin/merchant-applications
- POST /api/v1/admin/merchant-applications/{id}/decision
- GET /api/v1/admin/transaction-disputes
- POST /api/v1/admin/transaction-disputes/{id}/decision
- GET /api/v1/admin/campaigns
- POST /api/v1/admin/campaigns
- GET /api/v1/admin/link-submissions
- POST /api/v1/admin/link-submissions/{id}/decision

实际路由命名、分页、过滤和响应结构应遵循仓库现有 API 约定；不要为了照搬本提案而创建重复接口。

## 4. 写请求安全契约

- POST/PATCH/DELETE 必须校验 Session、CSRF、Origin/Referer 和内容类型。
- 所有写操作必须检查账户 active、邮箱验证、封禁/禁言、资源状态和 actor 权限。
- 交易写操作必须验证 actor 是 Buyer / Seller 或有案件授权的 Moderator。
- Merchant 写操作必须验证 MerchantMembership 的角色及 Merchant 状态。
- Campaign Entry 必须校验活动状态、地区、年龄/资格、规则版本和幂等键。
- 抽奖结果写入必须由受控 Worker / Admin 流程触发，不能通过公开 API 提交任意赢家。
- 外链跳转必须验证签名和策略，不接受任意目标 URL。
- 敏感文件下载必须使用短时授权 URL，禁止公开桶或可猜测对象键。

## 5. 幂等与并发

以下操作必须具备数据库唯一约束和幂等保护：
- LegalAcceptance：Account + DocumentVersion + AcceptanceType（注册期可在 Member 激活前接受）。
- MerchantApplication 提交：申请版本/状态锁。
- Transaction 请求：请求幂等键和重复请求保护。
- Transaction 状态变更：聚合版本或行锁 + TransactionEvent 唯一命令键。
- Review：Transaction + Reviewer 唯一。
- GiveawayEntry：Campaign + Member 唯一（多次报名规则另行明确）。
- Draw：Campaign + DrawVersion 唯一。
- PrizeClaim：Winner 唯一。
- LinkSubmission：申请人 + 规范化 URL + 活跃申请约束。
- Worker 重试：事件 ID 唯一。

## 6. 错误码建议

| 错误码 | HTTP | 含义 |
|---|---:|---|
| EMAIL_NOT_VERIFIED | 403 | 未完成邮箱验证 |
| MEMBER_SUSPENDED | 403 | 账户受限 |
| TRUST_LEVEL_REQUIRED | 403 | 未达到社区门槛 |
| MERCHANT_NOT_AUTHORIZED | 403 | 无商家管理权限 |
| MERCHANT_NOT_VERIFIED | 409 | 当前操作要求商家认证 |
| LEGAL_ACCEPTANCE_REQUIRED | 409 | 必须接受指定法律版本 |
| JURISDICTION_RESTRICTED | 403 | 当前地区不允许使用该功能 |
| TRANSACTION_STATE_CONFLICT | 409 | 交易状态不允许该转换 |
| TRANSACTION_PARTICIPANT_REQUIRED | 403 | 非交易参与方 |
| DISPUTE_ALREADY_OPEN | 409 | 已有未结案件 |
| CAMPAIGN_NOT_ELIGIBLE | 403 | 不符合活动资格 |
| CAMPAIGN_CLOSED | 409 | 活动已关闭 |
| ENTRY_ALREADY_EXISTS | 409 | 重复报名 |
| INVALID_OUTBOUND_TOKEN | 400 | 外链令牌无效 |
| OUTBOUND_BLOCKED | 403 | 外链被安全策略阻止 |
| EVIDENCE_ACCESS_DENIED | 403 | 无权访问私有证据 |

错误响应不得暴露是否存在某个私有 Merchant、Transaction、证据文件或用户邮箱。

## 7. 缓存与搜索

- 公开 Merchant、Campaign、Directory 页面仅在状态允许时缓存。
- Member 私有资料、Transaction、Conversation、Evidence、LegalAcceptance 和 PrivacyRequest 禁止公共 CDN 缓存。
- 私有 API 设置明确的 no-store / private cache 策略。
- Search 只索引公开且已审核字段；不索引法律材料、认证证据、联系方式、私信和纠纷证据。
- Merchant 暂停、目录撤销或活动关闭后必须及时失效公开缓存和搜索投影。
