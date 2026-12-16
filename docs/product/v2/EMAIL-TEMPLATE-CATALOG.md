# HelloPit V2 邮件模板目录与退订中心规范（EMAIL-TEMPLATE-CATALOG）

> **模块归属**：`notification`（集中管理模板、偏好中心与退订路由）；底层传输继续由 `src/shared/adapters/mail.ts`（HTTP / SMTP `multipart/alternative`）承接。  
> **语言策略**：`zh-CN` 为默认语言及唯一缺失翻译回退语言，`en` 为可选切换语言。**严禁**在各业务 Service 中直接硬编码邮件标题或正文，**严禁**将英文作为默认或缺失回退语言。

---

## 1. 邮件模板设计硬规范

### 1.1 语言优先级与整封模板回退规则
1. 收件人账户保存的语言偏好（`accounts.locale`）；
2. 若无明确账户设置（如尚未登录的受邀邮箱或历史无设置记录），默认使用 **`zh-CN`**；
3. **整封模板级全量回退**：当收件人设为 `en`，若对应模板在 `en` 下尚未定义，或任意局部片段/词条缺失英文版本时，**整封邮件统一回退使用完整的 `zh-CN` 模板渲染（Subject、HTML 与 Plain Text 同步一致）**，严禁“英文标题 + 中文正文”或单封邮件半中半英混合、亦绝不暴露未解析 Key；
4. 所有时间按收件人 IANA 时区（`accounts.time_zone`）配合实际生效渲染语言格式化。

### 1.2 视觉、格式与安全工程标准
- **双格式渲染与 SMTP MIME 硬规范**：每个模板必须同时生成结构完整的 **HTML（内联样式 + 移动端响应式单栏布局）** 与 **纯文本（`text/plain`）** 版本；`SmtpMailAdapter` 须构造合规 MIME `multipart/alternative` 报文，包含：
  - RFC 5322 `Date`、`Message-ID`（使用可配置域名，不硬编码 `@hellopit`）、可配置 `MAIL_EHLO_DOMAIN`、UTF-8 Base64 `Subject`；
  - `Content-Type: multipart/alternative; boundary="..."` 下内嵌 `text/plain; charset=UTF-8` 与 `text/html; charset=UTF-8`（采用 `quoted-printable` 或 `base64` 编码确保严格不超过 SMTP 998 字符单行上限并正确处理点填充）；
  - 全部自定义头与地址字段强制剔除 `\r`/`\n` 防范 SMTP 头部注入攻击。
- **统一品牌页眉页脚**：所有邮件共享 Brand Header（Logo/站点名）与 Footer（品牌信息、支持与法律页面链接、`/settings/notifications/email` 偏好中心链接；若属可选邮件，必须显著展示 `退订此类邮件` / `Unsubscribe` 链接）。
- **类型校验与 XSS 防护**：所有模板在构建期具备强类型变量 Schema；动态插入的用户昵称、标题、备注等一律执行严格 HTML 实体转义；严禁将动态文本直接拼接成未转义 HTML。
- **零敏感内容泄露与邮件 Token 六项硬规范**：
  1. **数据库只存哈希**：任何验证、重发、改密、换绑、企业邀请、Owner 转移、隐私核验与退订 Token 在数据库中**仅存储不可逆密码学哈希（如 SHA-256）**，绝不存储明文 Token；
  2. **明文仅存短暂内存**：高熵随机生成的明文 Token 仅在请求响应或直发渲染期间存在于短暂内存对象中，发送后立即随作用域释放销毁；
  3. **禁入 Outbox**：携带一次性明文安全 Token 的邮件（路径 A）**严禁**写入 PostgreSQL `outbox_events` 或 BullMQ Redis 载荷，统一走 `EmailDispatchPort` 内存集中渲染直发；
  4. **禁入日志/异常/Tracing/分析**：全系统结构化日志、异常堆栈、OpenTelemetry Tracing、分析埋点、`email_deliveries` 及前端/服务端错误上报中**严禁**记录明文 Token，含 `?token=` 参数的 URL 在日志与监控采集层强制脱敏剔除 Query；
  5. **发送失败安全重签发**：直发失败时允许在冷却与限流约束下作废旧 Token 哈希并重新签发全新高熵 Token（绝不通过读取数据库复用旧明文）；
  6. **防重放、有效期与幂等保护**：所有消费型认证 Token 强制单次原子条件更新（`WHERE consumed_at IS NULL AND expires_at > NOW()`）消费防重放并绑定短期可配置 TTL；退订 Token 绑定用户与类别支持重复 POST 幂等确认并返回安全错误码 `400 INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN`。

---

## 2. 邮件通知偏好中心与退订体系规范

### 2.1 标准路由与接口契约
- **登录后邮件通知设置页**：`/settings/notifications/email`（管理全部允许开关的可选类别及一键关闭全部可选邮件）。
- **公开免登录退订页**：`/email/unsubscribe?token=<opaque-token>`（无需重新登录；`GET` 请求仅校验 Token 并展示待退订类别确认界面，**严禁在 `GET` 时修改任何数据库偏好**，以防邮件安全网关/预加载器误触退订）。
- **退订执行端点**：`POST /api/v1/notifications/email/unsubscribe`
  - 同时支持前端确认按钮提交的 JSON 请求与邮件客户端触发的 **RFC 8058 一键退订**请求（`Content-Type: application/x-www-form-urlencoded` 且载荷含 `List-Unsubscribe=One-Click`）。
  - 仅在允许退订的可选类别邮件中附加头部：
    - `List-Unsubscribe: <https://<APP_URL>/email/unsubscribe?token=<opaque-token>>`
    - `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  - **必要服务/安全通知禁止错误附加一键退订头**，以免误导用户或关闭核心账户安全消息。

### 2.2 退订分类与 Token 安全
- **可选且可分类退订类别**：
  1. `community_activity`：社区互动（`@Mention`、Topic 回复、`Watch` 更新、`Upvote` 聚合）；
  2. `trade_updates`：非关键交易进展提醒（`Progress Update`、评价邀请、收到评价/回复等）；
  3. `product_updates`：未来若启用的产品动态或推广（必须独立可选授权，绝不与注册或入驻条款捆绑）。
- **不可关闭的必要服务与安全类别（`mandatory`）**：账户验证、密码重置、邮箱变更及安全提醒、OAuth 凭据变更、商家主体认证关键结果、企业 Owner 与成员安全变更、关键交易意向/建立/完成/取消/风险警示状态通知、重大法律政策更新与重签提醒、隐私请求进展与处理结果、必要举报处理与治理通知。
- **Token 生命周期、退信/投诉抑制与审计安全**：
  - 退订 Token 使用高熵加密随机不透明值，绑定收件人账户与邮件类别，数据库仅存储其 SHA-256 哈希，设置可配置长有效期并严格校验有效性；
  - 若 Token 格式无效、不存在或已过期，统一返回安全报错 **`400 INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN`**（`GET` 界面提示链接已失效并引导登录后访问 `/settings/notifications/email`，绝不泄露账户或邮箱是否存在）；
  - 有效 Token 支持**幂等重复 POST**（已退订再次 POST 仍返回 200 成功确认，不重复报错）；无法通过 Token 篡改他人设置；退订立即生效并阻止后续同类别邮件进入发送或实际投递，且**绝不影响站内通知**；
  - 每次退订记录写入 `email_unsubscribe_logs`（收件人引用、类别、来源 [`web_confirm` / `one_click_rfc8058` / `preference_center`]、时间与处理结果）；
  - 通过 `email_suppressions` 记录并校验硬退信（SMTP 5xx 永久退信 / HTTP 投递商硬退信回调）与垃圾邮件投诉（Spam Complaint），对处于抑制状态的地址阻止非必须重复打扰并记录可观测告警指标。

---

## 3. 全量邮件模板清单（65 项业务场景，64 个集中唯一模板 ID）

> 注：场景 1（注册邮箱验证）与场景 2（验证邮件重发）共用同一集中模板 `account.email_verification`，同时包含 V2.0.0-rc.1 新增的 Google OAuth 绑定与解绑通知模板（场景 64–65），因此总计覆盖 **65 项业务场景 / 64 个唯一 `templateId`**；CI 逐一对全部 64 个独立模板渲染及 65 项路由映射做 `zh-CN` 100% 完备性校验。

### 3.1 账户与安全类（12 项，`mandatory`）

| 序号 | 模板 ID (`templateId`) | 业务场景 | 接收对象 | 核心必需变量 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `account.email_verification` | 注册邮箱验证 | 待验证注册账户 | `username`, `verifyUrl`, `expiresInMinutes` |
| 2 | `account.email_verification` *(共用)* | 验证邮件重发（与场景 1 共用同一集中模板） | 未验证账户 | `username`, `verifyUrl`, `expiresInMinutes` |
| 3 | `account.password_reset` | 密码重置请求 | 已验证账户邮箱 | `username`, `resetUrl`, `expiresInMinutes` |
| 4 | `account.password_changed` | 密码修改成功安全通知 | 账户主邮箱 | `username`, `changedAtFormatted`, `settingsSecurityUrl` |
| 5 | `account.email_change_confirm` | 更换绑定邮箱 — 新邮箱验证 | 待验证新邮箱 | `username`, `newEmail`, `confirmUrl`, `expiresInMinutes` |
| 6 | `account.email_change_alert` | 更换绑定邮箱 — 旧邮箱安全提醒 | 当前绑定旧邮箱 | `username`, `pendingEmailMasked`, `requestedAtFormatted`, `securityUrl` |
| 7 | `account.email_change_completed` | 邮箱变更成功通知 | 新/旧邮箱（按安全政策） | `username`, `updatedAtFormatted`, `settingsUrl` |
| 8 | `account.oauth_github_bound` | GitHub OAuth 凭据绑定通知 | 账户主邮箱 | `username`, `githubLogin`, `boundAtFormatted`, `securityUrl` |
| 9 | `account.oauth_github_unbound` | GitHub OAuth 凭据解绑通知 | 账户主邮箱 | `username`, `githubLogin`, `unboundAtFormatted`, `securityUrl` |
| 64 | `account.oauth_google_bound` | Google OAuth 凭据绑定通知 | 账户主邮箱 | `username`, `googleAccountLabel`, `boundAtFormatted`, `securityUrl` |
| 65 | `account.oauth_google_unbound` | Google OAuth 凭据解绑通知 | 账户主邮箱 | `username`, `googleAccountLabel`, `unboundAtFormatted`, `securityUrl` |
| 10 | `account.deletion_or_privacy_completed` | 账户自助注销完成通知 | 申请人注销前原邮箱 | `requestPublicId`, `outcomeSummary`, `completedAtFormatted` |

### 3.2 商家认证与企业管理类（15 项，`mandatory`）

| 序号 | 模板 ID (`templateId`) | 业务场景 | 接收对象 | 核心必需变量 |
| :-: | :--- | :--- | :--- | :--- |
| 11 | `merchant.application_submitted` | 商家认证申请已提交 | 申请操作人 / 企业 Owner | `merchantDisplayName`, `merchantType`, `applicationPublicId`, `merchantCenterUrl` |
| 12 | `merchant.needs_information` | 商家申请需要补充资料 | 申请操作人 / 企业 Owner | `merchantDisplayName`, `applicationPublicId`, `actionSummary`, `merchantCenterUrl` |
| 13 | `merchant.individual_verified` | 个人商家认证通过 | 绑定 Member | `merchantDisplayName`, `verifiedAtFormatted`, `expiresAtFormatted`, `merchantProfileUrl` |
| 14 | `merchant.business_verified` | 企业商家认证通过 | 企业 Owner | `merchantDisplayName`, `verifiedAtFormatted`, `expiresAtFormatted`, `merchantProfileUrl` |
| 15 | `merchant.application_rejected` | 商家认证申请被拒绝及原因 | 申请操作人 / 企业 Owner | `merchantDisplayName`, `applicationPublicId`, `rejectionReasonSummary`, `canReapply`, `merchantCenterUrl` |
| 16 | `merchant.verification_expiring` | 商家认证即将到期提醒 | 个人商家本人 / 企业 Owner | `merchantDisplayName`, `expiresAtFormatted`, `renewUrl` |
| 17 | `merchant.verification_expired` | 商家认证到期通知 | 个人商家本人 / 企业 Owner | `merchantDisplayName`, `expiredAtFormatted`, `renewUrl` |
| 18 | `merchant.withdrawn` | 商家主动退出通知 | 个人商家本人 / 企业 Owner | `merchantDisplayName`, `withdrawnAtFormatted`, `merchantCenterUrl` |
| 19 | `merchant.suspended` | 商家被平台暂停通知 | 个人商家本人 / 企业全部有效 Owner | `merchantDisplayName`, `reasonSummary`, `suspendedAtFormatted`, `supportUrl` |
| 20 | `merchant.member_invited` | 企业成员邀请邮件 | 受邀白名单邮箱用户 | `merchantDisplayName`, `assignedRole`, `inviterUsername`, `inviteAcceptUrl`, `expiresAtFormatted` |
| 21 | `merchant.member_invite_accepted` | 企业成员接受邀请通知 | 邀请人 / 企业 Owner | `merchantDisplayName`, `memberUsername`, `assignedRole`, `acceptedAtFormatted` |
| 22 | `merchant.member_role_changed` | 企业成员权限变更通知 | 目标成员及企业 Owner | `merchantDisplayName`, `memberUsername`, `previousRole`, `nextRole`, `changedAtFormatted` |
| 23 | `merchant.member_revoked` | 企业成员被撤权通知 | 被撤权成员 | `merchantDisplayName`, `revokedAtFormatted` |
| 24 | `merchant.ownership_transfer_invited` | 企业 Owner 转移邀请 | 目标新 Owner 成员 | `merchantDisplayName`, `currentOwnerUsername`, `transferAcceptUrl`, `expiresAtFormatted` |
| 25 | `merchant.ownership_transfer_completed` | 企业 Owner 转移完成通知 | 原 Owner 与新 Owner | `merchantDisplayName`, `previousOwnerUsername`, `newOwnerUsername`, `completedAtFormatted` |

### 3.3 交易意向与交易生命周期类（19 项）

> **隐私硬约束**：下列所有交易邮件正文绝不携带实际联系方式明文或 `Progress Update` 详细文本，一律引导跳转登录后受控页面。

| 序号 | 模板 ID (`templateId`) | 业务场景 | 类别 | 接收对象 | 核心必需变量 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 26 | `trade.intent_received` | 收到新的 Trade Intent | `mandatory` | 发帖方（个人或授权 `Owner`/`Trade Manager`） | `topicTitle`, `intentPublicId`, `requesterDisplayName`, `intentUrl` |
| 27 | `trade.intent_accepted` | Trade Intent 被接受，正式创建 Trade Transaction | `mandatory` | 发起方（个人或授权交易成员） | `topicTitle`, `transactionPublicId`, `transactionUrl` |
| 28 | `trade.intent_declined` | Trade Intent 被拒绝 | `mandatory` | 发起方 | `topicTitle`, `intentPublicId`, `declineReasonSummary`, `topicUrl` |
| 29 | `trade.intent_withdrawn` | Trade Intent 被发起方撤回 | `mandatory` | 发帖方 | `topicTitle`, `intentPublicId`, `topicUrl` |
| 30 | `trade.intent_expired` | Trade Intent 自动过期 | `mandatory` | 发起方（及可选发帖方） | `topicTitle`, `intentPublicId`, `expiredAtFormatted`, `topicUrl` |
| 31 | `trade.intent_closed_by_topic` | Trade Intent 因原 Topic 关闭而失效 | `mandatory` | 发起方 | `topicTitle`, `intentPublicId`, `topicClosedReason`, `topicUrl` |
| 32 | `trade.progress_updated` | 收到新的 Progress Update | **`trade_updates` (可退订)** | 对手方有效交易成员 | `transactionPublicId`, `actorPartyDisplayName`, `transactionUrl` |
| 33 | `trade.contact_disclosed` | 交易对方向自己披露联系方式 | `mandatory` | 对手方有效交易成员 | `transactionPublicId`, `discloserPartyDisplayName`, `channelTypeLabel`, `transactionUrl` |
| 34 | `trade.completion_claimed` | 收到交易完成声明 | `mandatory` | 对手方有效交易成员 | `transactionPublicId`, `claimantPartyDisplayName`, `confirmDeadlineFormatted`, `transactionUrl` |
| 35 | `trade.completion_claim_withdrawn` | 完成声明被撤回 | `mandatory` | 对手方有效交易成员 | `transactionPublicId`, `claimantPartyDisplayName`, `transactionUrl` |
| 36 | `trade.completion_claim_rejected` | 完成声明被退回 | `mandatory` | 声明方有效交易成员 | `transactionPublicId`, `responderPartyDisplayName`, `transactionUrl` |
| 37 | `trade.completion_claim_timed_out` | 完成确认超时并退回 `InProgress` | `mandatory` | 交易双方有效交易成员 | `transactionPublicId`, `timedOutAtFormatted`, `transactionUrl` |
| 38 | `trade.transaction_completed` | 双方确认交易完成 | `mandatory` | 交易双方有效交易成员 | `transactionPublicId`, `completedAtFormatted`, `transactionUrl` |
| 39 | `trade.transaction_cancelled` | 对方单方面取消交易记录 | `mandatory` | 对手方有效交易成员 | `transactionPublicId`, `cancelledByRoleLabel`, `transactionUrl` |
| 40 | `trade.transaction_expired` | 交易因长期无活动而过期 | `mandatory` | 交易双方有效交易成员 | `transactionPublicId`, `expiredAtFormatted`, `transactionUrl` |
| 41 | `trade.topic_disputed_warning` | 原 Trade Topic 进入 `Disputed` 后的风险警示 | `mandatory` | 名下未完结交易参与双方 | `topicTitle`, `transactionPublicId`, `topicUrl`, `transactionUrl` |
| 42 | `trade.merchant_suspended_warning` | 商家被暂停后，存量交易对手方收到风险警示 | `mandatory` | 存量未完结交易的对手方 | `merchantDisplayName`, `transactionPublicId`, `transactionUrl` |
| 43 | `trade.review_invited` | 已完成交易的评价邀请 | **`trade_updates` (可退订)** | `Completed` 交易双方主体 | `transactionPublicId`, `reviewDeadlineFormatted`, `reviewUrl` |
| 44 | `trade.review_or_reply_received` | 收到评价（公开后）或评价回复通知 | **`trade_updates` (可退订)** | 被评方 / 原评价方 | `transactionPublicId`, `reviewUrl` |

### 3.4 举报与社区治理类（5 项，`mandatory`）

| 序号 | 模板 ID (`templateId`) | 业务场景 | 接收对象 | 核心必需变量 |
| :-: | :--- | :--- | :--- | :--- |
| 45 | `moderation.report_submitted` | 举报提交成功 | 举报人 | `reportPublicId`, `targetSummary`, `myReportsUrl` |
| 46 | `moderation.report_needs_info` | 举报需要补充信息（如适用） | 举报人 | `reportPublicId`, `requestPrompt`, `myReportsUrl` |
| 47 | `moderation.report_status_updated` | 举报处理状态更新 | 举报人 | `reportPublicId`, `visibleStatus`, `myReportsUrl` |
| 48 | `moderation.report_resolved` | 举报处理完成通知（不含内部审核笔记） | 举报人 | `reportPublicId`, `outcomeSummary`, `resolvedAtFormatted`, `myReportsUrl` |
| 49 | `moderation.governance_action_notice` | 相关账号或商家治理措施的必要通知 | 受处置账号 / 商家 Owner | `targetTypeLabel`, `actionSummary`, `reasonSummary`, `appealOrSupportUrl` |

### 3.5 法律政策与隐私请求类（10 项，`mandatory`）

| 序号 | 模板 ID (`templateId`) | 业务场景 | 接收对象 | 核心必需变量 |
| :-: | :--- | :--- | :--- | :--- |
| 50 | `legal.policy_major_update` | 重大法律政策更新通知 | 受影响激活用户 / 商家 Owner | `documentTitle`, `version`, `effectiveAtFormatted`, `revisionSummary`, `documentUrl` |
| 51 | `legal.policy_reacceptance_required` | 需要重新接受法律政策的提醒 | 需重签用户 / 商家 Owner | `documentTitle`, `version`, `reacceptUrl` |
| 52 | `privacy.request_submitted` | 隐私请求提交成功 | 申请人 | `requestPublicId`, `requestTypeLabel`, `submittedAtFormatted`, `privacyCenterUrl` |
| 53 | `privacy.verification_required` | 隐私请求需要身份验证 | 申请人 | `requestPublicId`, `verifyActionUrl`, `expiresAtFormatted` |
| 54 | `privacy.request_status_updated` | 隐私请求处理状态更新 | 申请人 | `requestPublicId`, `statusLabel`, `updatedAtFormatted`, `privacyCenterUrl` |
| 55 | `privacy.export_ready` | 数据导出包生成完成 | 申请人 | `requestPublicId`, `exportDownloadUrl`, `linkExpiresAtFormatted` |
| 56 | `privacy.export_expiring` | 数据导出下载链接即将过期（如适用） | 申请人 | `requestPublicId`, `exportDownloadUrl`, `linkExpiresAtFormatted` |
| 57 | `privacy.request_completed` | 隐私请求完成（含法定保留说明摘要） | 申请人 | `requestPublicId`, `outcomeSummary`, `completedAtFormatted` |
| 58 | `privacy.request_rejected` | 隐私请求被拒绝或部分拒绝及理由 | 申请人 | `requestPublicId`, `reasonSummary`, `appealOrContactUrl` |
| 59 | `privacy.account_deletion_completed` | 账户删除请求处理完成 | 申请人指定联系邮箱 | `requestPublicId`, `completedAtFormatted`, `retentionNoticeSummary` |

### 3.6 社区活动通知类（4 项，`community_activity` 可退订）

| 序号 | 模板 ID (`templateId`) | 业务场景 | 类别 | 接收对象 | 核心必需变量 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 60 | `community.mention` | 讨论中被 `@Mention` | **`community_activity`** | 被提及激活 Member | `topicTitle`, `floor`, `actorUsername`, `topicFloorUrl` |
| 61 | `community.topic_reply` | 发布的 Topic 收到新 Reply | **`community_activity`** | Topic 作者 | `topicTitle`, `floor`, `actorUsername`, `topicFloorUrl` |
| 62 | `community.watch_reply` | 关注的 Topic 有新 Reply（Watch） | **`community_activity`** | Watch 订阅者 | `topicTitle`, `floor`, `actorUsername`, `topicFloorUrl` |
| 63 | `community.upvote_aggregate` | Upvote 聚合通知（按对象聚合，不逐次发信轰炸） | **`community_activity`** | Topic / Reply 作者 | `targetSummary`, `aggregateCount`, `targetUrl` |
