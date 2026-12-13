# HelloPit V2 领域模型

> 状态：Draft for review  
> 设计原则：保留 V1 八模块所有权；V2 新增限界上下文；跨模块只能通过公开 Service、稳定查询契约或 Outbox 领域事件协作。

## 1. 上下文地图

### V1 既有模块

| 模块 | 领域所有权 |
|---|---|
| Identity | Account、Session、Member、Trust Level、OAuth Identity |
| Taxonomy | Tab、Node、Node Moderator Binding |
| Discussion | Topic、Reply、Append、Trade Topic、TradeDetails |
| Engagement | Upvote、Bookmark、Watch、Ignore、Checkin、Credit Ledger |
| Notification | Notification、Outbox、SSE |
| Moderation | Report、Moderation Log、治理动作 |
| Media | 上传、图像处理、对象存储适配 |
| Search | 搜索索引、公开检索 |

### V2 新增或扩展上下文

| 上下文 | 责任 | 不负责 |
|---|---|---|
| Localization（Identity / Shared capability） | Locale、Time Zone、地区格式偏好 | 不拥有法律适用判断 |
| Legal | 法律文件、版本、接受记录、隐私请求、保留策略 | 不直接读取任意业务模块私有表 |
| Merchant | 商家档案、成员授权、申请、验证、商家状态 | 不决定 Member TL |
| Marketplace | Trade Transaction、参与方、交易事件、履约确认、评价 | 不处理资金、付款和托管 |
| Messaging | 与 Transaction 关联的私有沟通 | 不提供全站任意 DM |
| Campaign | Campaign、Giveaway、Entry、Draw、Winner Claim | 不处理付费抽奖或 Credit 下注 |
| Link Safety | 外链令牌、目标规范化、风险决策和跳转 | 不代理抓取目标网站 |
| Link Directory | 友链申请、目录条目、Partner、Sponsor 披露 | 不替代 Link Safety |
| Moderation 扩展 | Merchant / Transaction / Campaign / Link 举报、案件和申诉 | 不直接拥有其他模块的业务数据 |

## 2. 关键实体与聚合

### 2.1 Legal

- **LegalDocument**：稳定文档标识、类型、slug、适用范围。
- **LegalDocumentVersion**：不可变版本、locale、jurisdiction、正文内容/内容哈希、发布日期、生效时间、修订摘要、替代关系、状态。
- **LegalAcceptance**：Account、文档版本、接受类型、时间、locale、jurisdiction、接受流程版本和最小必要审计元数据；注册期可在 Member 激活前记录，激活后沿用同一 Account。
- **ConsentRecord**：可选、可撤回的独立 consent；不得与合同接受混用。
- **PrivacyRequest**：数据访问、更正、导出、删除、限制处理或投诉请求；有身份验证、处理人、期限、状态和结果。
- **RetentionRule**：数据类别、保留期限、法律保留例外、清理策略及策略版本。

不变量：
- 已发布 LegalDocumentVersion 不可原位覆盖。
- LegalAcceptance 必须指向准确版本。
- 必须接受的合同条款、隐私告知记录和可选 consent 使用不同记录类型。
- 隐私请求处理不允许直接物理删除仍需依法保留的记录；必须有可解释的例外和期限。

### 2.2 Merchant

- **Merchant**：商家主体；type 为 Individual / Business；公开资料和私有法律资料分离。
- **MerchantMembership**：Member 对 Merchant 的授权关系，角色 Owner / Admin / Editor。
- **MerchantApplication**：申请内容、主体类型、提交版本、补件请求、申请状态。
- **MerchantVerificationCase**：核验类型、审核人、结论、依据、时间、有效期、复核时间和申诉状态。
- **MerchantEvidence**：私有证据对象引用、类别、加密元数据、访问策略、保留期限；禁止在日志中复制原始材料。
- **MerchantBadge**：具体认证声明，例如个人身份、企业注册、网站控制；不得只有语义模糊的“官方认证”。
- **MerchantStatusHistory**：状态变化和理由的追加式审计记录。

Merchant 状态：
- Draft → Submitted → UnderReview → Verified
- UnderReview → NeedsInformation → Submitted
- UnderReview → Rejected
- Verified → Suspended / Expired / Withdrawn
- Rejected / Expired 可按规则重新申请。

不变量：
- Merchant 与 Member 是不同聚合。
- 一名 Member 可管理多个 Merchant，一个 Merchant 可有多个 Membership。
- 每个 Merchant 至少有一个有效 Owner；Owner 转移需重新认证和审计。
- Verified 仅表示具体声明已核验，不代表平台担保商家经营、商品或履约。
- Merchant Verification 不改变 Trust Level。
- Business 的法律名称、注册号和证据不可进入公开 DTO。

### 2.3 Marketplace

- **Trade Topic**：V1 Discussion 所有；代表公开交易信息。
- **Trade Transaction**：Marketplace 所有；代表双方自愿记录的一次交易过程。
- **TransactionParticipant**：Buyer / Seller 及其 Member 或 Merchant 代表身份。
- **TransactionEvent**：不可变状态历史、操作者、原因、时间和关联请求。
- **FulfillmentUpdate**：参与方对交付进度的声明；不是平台核验事实。
- **TradeReview**：完成交易后的参与方评价。
- **TransactionDispute**：与单笔 Transaction 关联的纠纷案件引用和当前状态。
- **TradeEvidence**：私有证据引用和访问策略。

Transaction 状态：
- Requested
- Accepted
- Declined
- InProgress
- CompletionPending
- Completed
- Cancelled
- Expired
- Disputed

建议转换：
- Requested → Accepted / Declined / Expired
- Accepted → InProgress / Cancelled / Expired
- InProgress → CompletionPending / Cancelled / Disputed / Expired
- CompletionPending → Completed / InProgress / Disputed
- Disputed → InProgress / CompletionPending / Completed / Cancelled（必须由有权限的案件处理流程明确恢复，不得由用户绕过）。Completed 仅可在可配置的完成后争议窗口内由案件流程转入 Disputed。
- Declined / Cancelled / Expired 为终态；Completed 在争议窗口结束后成为终态。如需重新交易，应创建新 Transaction。

完成规则：
- 一方提交完成声明后进入 CompletionPending。
- 另一方确认后才进入 Completed。
- 不响应不得推定已付款或已交付。
- 状态变更必须写入 TransactionEvent，且具备幂等键。
- 一笔 Trade Topic 可关联多笔 Transaction。
- Transaction Disputed 不自动改变 Trade Topic 的公开 TradeStatus；如需公开警示，由 Moderation 决定。

### 2.4 Messaging

- **TransactionConversation**：一笔 Transaction 一个受限会话。
- **Message**：会话内消息，具有发送者、时间、正文和编辑/撤回策略。
- **MessageAttachment**：私有 Media 引用。
- **ConversationAccessGrant**：交易参与方及授权案件审核人员的访问范围。

不变量：
- 不存在无交易关系的通用用户对话。
- 会话访问必须每次在服务端验证 TransactionParticipant / Moderator 授权。
- 案件访问不能自动授予全站消息访问权限。
- 删除账户、交易关闭、法律保留和隐私请求遵循统一 RetentionRule。
- 消息不作为平台已验证付款、交付或合同成立的证明。

### 2.5 Campaign & Giveaway

- **Campaign**：活动主档、类型、地区、locale、时间和状态。
- **CampaignRuleVersion**：报名规则、资格、限制、隐私说明和锁定版本。
- **GiveawayPrize**：奖品描述、数量、履约方、地区限制和领取期限。
- **GiveawayEntry**：Member 的有效报名记录和去重依据。
- **DrawSnapshot**：截止时参与者集合的不可变快照及哈希。
- **DrawRecord**：算法版本、随机性承诺、执行人/Worker、结果和验证信息。
- **Winner**：中奖资格和顺序。
- **PrizeClaim**：中奖者确认、地址/交付信息收集状态和发放记录。

不变量：
- 默认免费参与；不扣 Credit、不收款、不出售抽奖机会。
- 报名开始后规则版本不可静默修改。
- 抽奖前锁定资格快照。
- 抽奖结果可审计；更正必须追加记录。
- 不在没有地区规则的地区开放活动。
- 奖品交付数据按最小化原则收集，完成后按政策清理。

### 2.6 Link Safety

- **OutboundLinkToken**：服务端签发的目标引用或签名载荷，带版本、签发时间和失效策略。
- **RedirectDecision**：允许、警告或阻止的策略决定。
- **BlockedDomainRule**：域名/主机阻断或警告规则。
- **OutboundReport**：用户对外链风险的举报。

不变量：
- 目标 URL 不能由未签名用户参数任意指定。
- 仅允许 HTTP/HTTPS；规范化并拒绝危险协议、凭据、控制字符和非法主机。
- 跳转服务不代理外部响应体。
- 目标域名和完整地址在中间页清晰展示。
- 安全检查不声称可完全识别所有钓鱼或 DNS rebinding。

### 2.7 Link Directory

- **LinkSubmission**：申请人提交的网站和关系类型。
- **DirectoryListing**：审核通过后的公开条目。
- **LinkHealthCheck**：检查时间、HTTP 结果、重定向链、异常和下次检查时间。
- **PartnerRelationship**：官方合作关系和有效期。
- **SponsorshipDisclosure**：赞助/广告关系、展示位置和披露文案版本。

不变量：
- 未审核条目不得公开。
- 友情链接、官方合作伙伴和 Sponsor 独立标记。
- 不强制 reciprocal link。
- 检测器必须隔离出站、限制 DNS/IP/重定向/超时/响应体，防止 SSRF。
- Sponsor 必须有明确商业披露。

## 3. 关键关系

- Account 1:N MerchantMembership；Merchant 1:N MerchantMembership。
- Merchant 1:N MerchantApplication / VerificationCase / Evidence。
- Trade Topic 1:N Trade Transaction。
- Trade Transaction 1:N TransactionEvent / Message / Evidence；每笔交易有固定 Buyer 和 Seller。
- Trade Transaction 0:N TradeReview，按参与方唯一约束限制每方最多一份。
- Trade Transaction 0:1 活跃 TransactionDispute（历史案件可多条但需明确关闭/重开规则）。
- Campaign 1:N GiveawayPrize / Entry / DrawRecord；Winner 关联 Entry 与 Prize。
- LegalDocument 1:N LegalDocumentVersion；LegalAcceptance 指向确切版本。
- LinkSubmission 经审核后创建/更新 DirectoryListing。

## 4. 领域事件

事件名称建议采用稳定、版本化的领域语言：
- legal.document.published.v1
- legal.acceptance.recorded.v1
- legal.privacy_request.opened.v1
- merchant.application.submitted.v1
- merchant.verification.completed.v1
- merchant.status.changed.v1
- marketplace.transaction.requested.v1
- marketplace.transaction.accepted.v1
- marketplace.transaction.completed.v1
- marketplace.transaction.disputed.v1
- marketplace.review.submitted.v1
- campaign.entry.created.v1
- campaign.draw.completed.v1
- campaign.prize.claimed.v1
- linksafety.redirect.blocked.v1
- directory.listing.approved.v1
- directory.listing.health_changed.v1

事件只通过 Outbox 可靠投递；Redis Pub/Sub 仅作瞬时通知扇出，不是事实存储。事件载荷仅携带必要 ID 和非敏感元数据，消费者按需调用公开 Service 读取授权数据。

## 5. 数据分类

| 分类 | 示例 | 规则 |
|---|---|---|
| Public | 商家公开名称、已发布活动、公开目录条目 | 可公开缓存和索引，但需状态校验 |
| Member Private | 个人偏好、私有 Transaction 详情 | 登录授权后读取，不得公共缓存 |
| Restricted | 纠纷证据、商家申请材料、私信附件 | 私有存储、最小授权、下载审计 |
| Highly Sensitive | 身份证件、企业注册证明中的个人信息 | 默认不长期保存；必要时应用层加密、双重授权、短期保留 |
| Audit | 状态变更、审批理由、版本接受记录 | 追加式、最小化，不复制原始敏感内容 |

## 6. 一致性与幂等

- 每个写命令有明确 actor、aggregate、权限、幂等键和时间来源。
- 状态变更、事件记录和 Outbox 写入同一数据库事务。
- 重要唯一性由数据库约束保证，不依赖前端按钮禁用。
- 任何重试都不能重复创建 Entry、Ledger、TransactionEvent、Review 或 Acceptance。
- 对跨模块投影允许最终一致，但权限检查必须基于权威模块的最新状态。
- 所有后台批处理使用分页、限批、重试退避和可恢复游标。

## 7. V1 兼容与迁移

- V1 TradeDetails 不被改写为 Transaction；新增 Transaction 以 trade_topic_id 关联。
- V1 TradeStatus 五态继续作为公开信息状态；Transaction 状态独立。
- V1 Credit Ledger 不承担支付或奖品价值记账。
- V1 Member、TL、Moderator、Admin 不因 Merchant 状态变化而自动变更。
- 先新增表和只读投影，再接入写流程；不进行破坏性列重命名或删除。
- V1 数据无需批量生成虚假 Transaction；历史 Trade Topic 不自动补造买家、卖家确认或评价。
