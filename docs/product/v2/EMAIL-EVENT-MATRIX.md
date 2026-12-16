# HelloPit V2 邮件事件路由与发送治理矩阵（EMAIL-EVENT-MATRIX）

> **双路径投递架构**：  
> - **路径 A（含一次性明文安全 Token 即时认证邮件）**：业务校验通过后经 `EmailDispatchPort` 调用 `notification` 统一渲染直发网关（实时白名单 + 抑制检查 + 内存渲染 + `MailAdapter.send()` + 写无明文 Token 的 `email_deliveries`），**严禁将明文 Token 落库进 `outbox_events`**。  
> - **路径 B（不含明文 Token 的领域通知邮件）**：同事务落库 `outbox_events` → BullMQ Worker 异步消费 → **发送前三重复查（实时中央白名单 + 偏好/退订 + 抑制表）** → `MailAdapter.send()`。  
> **红线规则**：绝不因事件已进入 `outbox_events` 而绕过后续的域名移除拦截或用户退订；命中拦截态时必须正常完成 Job 并落库终态，**严禁抛异常重试或入 `dead_letter`**。

---

## 1. 通用发送管线约束

1. **业务入口检查**：除公开单向退订外的任何业务触发点，若收件邮箱域名不在中央白名单中，直接拦截（写接口返 `403 EMAIL_DOMAIN_NOT_ALLOWED`，后台批处理跳过并写入安全审计），不进入正常投递队列。
2. **双路径落库与邮件 Token 零明文留存**：
   - **路径 A（即时直发，禁落 `outbox_events`）**：适用于 `identity.email_verification.requested.v1`（首次/重发）、`identity.password_reset.requested.v1`、`identity.email_change.requested.v1`（含新/旧邮箱双发）、`merchant.member.invited.v1`、`merchant.ownership_transfer.invited.v1`、`legal.privacy_request.verify.v1` 等携带一次性明文安全 Token 的邮件。必须走 `notification` 集中模板渲染引擎（彻底替换 V1 `identity/service.ts` 与 `lifecycle-service.ts` 内的硬编码文本），且严格遵守邮件 Token 六项规范：**仅数据库存 SHA-256 哈希、明文仅存在短暂内存渲染作用域、绝不写入 `outbox_events`/BullMQ/日志/异常堆栈/Tracing/分析埋点、URL `?token=` 脱敏、失败时作废旧哈希重签发新 Token、消费时原子防重放且带短 TTL**；
   - **路径 B（事务 Outbox 投递）**：其余不含一次性明文 Token 的通知事件在主业务同一 PostgreSQL 事务内写入 `outbox_events`（含确定性 `idempotency_key`）。
3. **Worker 发送前三重复查（Pre-Send Gate）与终态处理契约**：
   - **Check 1（中央白名单唯一事实源实时校验）**：实际调用 `MailAdapter.send()` 前实时调用 `identity` 中央白名单校验服务（不依赖易漂移的 `accounts` 状态列）。若域名已被移出或白名单为空，**立即终止投递**，写入 `email_deliveries.status = 'blocked_allowlist'` 与安全拦截审计，**并正常返回完成该 Worker Job（绝不抛异常触发 BullMQ 退避重试，绝不转入 `dead_letter`）**。
   - **Check 2（偏好与退订复查）**：对 `community_activity`、`trade_updates`、`product_updates` 类邮件，发送前读取收件人最新 `email_preferences`。若用户已在排队期间退订或关闭全部可选邮件，立即写入 `email_deliveries.status = 'skipped_unsubscribed'` 并**正常返回结束 Job（不重试、不入 `dead_letter`）**。
   - **Check 3（退信与投诉抑制 + 永久失败分级）**：发送前检查 `email_suppressions`；若收件邮箱处于硬退信（`hard_bounce`）或垃圾邮件投诉（`spam_complaint`）抑制状态，对非极高优先账户安全提示写入 `email_deliveries.status = 'suppressed'` 并**正常返回结束 Job**。实际投递遇网络超时/4xx 瞬时失败按指数退避重试直至 `dead_letter` 并告警；若返回确定性 SMTP 5xx 永久退信则标记 `failed_permanent`、停止重试并触发抑制评估，不再无限重试。
4. **隐私与日志纪律**：系统日志与 `email_deliveries` 仅记录 `template_id`、`outbox_id`、状态、脱敏/哈希收件人引用与失败码，严禁写入明文 Token、私密联系方式或认证原文。

---

## 2. 事件 → 模板完整路由矩阵

| 事件标识 (`event_type`) | 关联 `templateId` | 通知分类 | 允许退订 | RFC 8058 Header | 接收主体解析与权限注意 | 投递路径与重试策略 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| `identity.email_verification.requested.v1` | `account.email_verification` | `mandatory` | 否 | 无 | 注册/重发目标账户邮箱（含未激活状态） | **路径 A 直发**（禁明文 Token 落 Outbox）；限流保护 |
| `identity.password_reset.requested.v1` | `account.password_reset` | `mandatory` | 否 | 无 | 已验证且白名单有效主邮箱；防枚举静默失败 | **路径 A 直发**；短期失效防延迟重放 |
| `identity.password.changed.v1` | `account.password_changed` | `mandatory` | 否 | 无 | 当前主邮箱 | **路径 B Outbox**；标准重试 + 死信告警 |
| `identity.email_change.requested.v1` | `account.email_change_confirm` + `account.email_change_alert` | `mandatory` | 否 | 无 | 分别投递待验证新邮箱与安全告警至旧邮箱 | **路径 A 直发**（含 Token 部分禁入库）；双方均校验白名单 |
| `identity.email_change.completed.v1` | `account.email_change_completed` | `mandatory` | 否 | 无 | 新主邮箱（及按安全需要告知原邮箱） | **路径 B Outbox**；标准重试 + 死信告警 |
| `identity.oauth_github.bound.v1` | `account.oauth_github_bound` | `mandatory` | 否 | 无 | 账户主邮箱 | **路径 B Outbox**；标准重试 |
| `identity.oauth_github.unbound.v1` | `account.oauth_github_unbound` | `mandatory` | 否 | 无 | 账户主邮箱 | **路径 B Outbox**；标准重试 |
| `identity.oauth_google.bound.v1` | `account.oauth_google_bound` | `mandatory` | 否 | 无 | 账户主邮箱 | **路径 B Outbox**；标准重试 |
| `identity.oauth_google.unbound.v1` | `account.oauth_google_unbound` | `mandatory` | 否 | 无 | 账户主邮箱 | **路径 B Outbox**；标准重试 |
| `identity.account.deleted.v1` | `account.deletion_or_privacy_completed` | `mandatory` | 否 | 无 | 自助注销账户原主邮箱（事务前抓取快照投递后擦除） | **路径 B Outbox**；投递后清除快照邮箱 |
| `merchant.application.submitted.v1` | `merchant.application_submitted` | `mandatory` | 否 | 无 | 个人商家本人 / 企业提交人及 `Owner` | **路径 B Outbox**；标准重试 |
| `merchant.application.needs_info.v1` | `merchant.needs_information` | `mandatory` | 否 | 无 | 个人商家本人 / 企业 `Owner` | **路径 B Outbox**；标准重试 |
| `merchant.verification.approved.v1` | `merchant.individual_verified` / `merchant.business_verified` | `mandatory` | 否 | 无 | 个人本人 / 企业 `Owner` | **路径 B Outbox**；标准重试 |
| `merchant.application.rejected.v1` | `merchant.application_rejected` | `mandatory` | 否 | 无 | 个人本人 / 企业 `Owner` | **路径 B Outbox**；不附敏感材料原文 |
| `merchant.verification.expiring.v1` | `merchant.verification_expiring` | `mandatory` | 否 | 无 | 个人本人 / 企业 `Owner` | **路径 B Outbox**；幂等键防按天重复发 |
| `merchant.status.expired.v1` | `merchant.verification_expired` | `mandatory` | 否 | 无 | 个人本人 / 企业 `Owner` | **路径 B Outbox**；标准重试 |
| `merchant.status.withdrawn.v1` | `merchant.withdrawn` | `mandatory` | 否 | 无 | 个人本人 / 企业 `Owner` | **路径 B Outbox**；标准重试 |
| `merchant.status.suspended.v1` | `merchant.suspended` | `mandatory` | 否 | 无 | 个人本人 / 企业全部有效 `Owner` | **路径 B Outbox**；高优先级重试 |
| `merchant.member.invited.v1` | `merchant.member_invited` | `mandatory` | 否 | 无 | 受邀目标邮箱（严检白名单） | **路径 A 直发**（含短时效安全 Token） |
| `merchant.member.invite_accepted.v1` | `merchant.member_invite_accepted` | `mandatory` | 否 | 无 | 邀请者 / 企业 `Owner` | **路径 B Outbox**；标准重试 |
| `merchant.member.role_changed.v1` | `merchant.member_role_changed` | `mandatory` | 否 | 无 | 变更成员及 `Owner` | **路径 B Outbox**；标准重试 |
| `merchant.member.revoked.v1` | `merchant.member_revoked` | `mandatory` | 否 | 无 | 被撤权成员（不含未授权交易细节） | **路径 B Outbox**；标准重试 |
| `merchant.ownership_transfer.invited.v1` | `merchant.ownership_transfer_invited` | `mandatory` | 否 | 无 | 目标新 `Owner` 邮箱 | **路径 A 直发**（含短时效安全 Token） |
| `merchant.ownership_transfer.completed.v1` | `merchant.ownership_transfer_completed` | `mandatory` | 否 | 无 | 原 `Owner` 与新 `Owner` | **路径 B Outbox**；标准重试 |
| `marketplace.intent.created.v1` | `trade.intent_received` | `mandatory` | 否 | 无 | 发帖方（若为企业，投递当前有效 `Owner`+`Trade Manager`，**排除 `Editor`**） | **路径 B Outbox**；发送前校验成员当前仍有效 |
| `marketplace.intent.accepted.v1` | `trade.intent_accepted` | `mandatory` | 否 | 无 | 发起方主体授权交易成员 | **路径 B Outbox**；标准重试 |
| `marketplace.intent.declined.v1` | `trade.intent_declined` | `mandatory` | 否 | 无 | 发起方主体授权交易成员 | **路径 B Outbox**；标准重试 |
| `marketplace.intent.withdrawn.v1` | `trade.intent_withdrawn` | `mandatory` | 否 | 无 | 发帖方主体授权交易成员 | **路径 B Outbox**；标准重试 |
| `marketplace.intent.expired.v1` | `trade.intent_expired` | `mandatory` | 否 | 无 | 发起方主体授权交易成员 | **路径 B Outbox**；幂等键防批处理重复 |
| `marketplace.intent.closed_by_topic.v1` | `trade.intent_closed_by_topic` | `mandatory` | 否 | 无 | 原待处理意向发起方 | **路径 B Outbox**；幂等键防重复 |
| `marketplace.progress.created.v1` | `trade.progress_updated` | **`trade_updates`** | **是** | **必须** | 对手方授权交易成员（**正文中严禁放 Progress 文本**） | **路径 B Outbox**；退订即拦截不重试 |
| `marketplace.contact.disclosed.v1` | `trade.contact_disclosed` | `mandatory` | 否 | 无 | 对手方授权交易成员（**正文中严禁放联系方式明文**） | **路径 B Outbox**；标准重试 |
| `marketplace.completion.claimed.v1` | `trade.completion_claimed` | `mandatory` | 否 | 无 | 对手方授权交易成员（含截止时间） | **路径 B Outbox**；标准重试 |
| `marketplace.completion.withdrawn.v1` | `trade.completion_claim_withdrawn` | `mandatory` | 否 | 无 | 对手方授权交易成员 | **路径 B Outbox**；标准重试 |
| `marketplace.completion.rejected.v1` | `trade.completion_claim_rejected` | `mandatory` | 否 | 无 | 原声明方授权交易成员 | **路径 B Outbox**；标准重试 |
| `marketplace.completion.timed_out.v1` | `trade.completion_claim_timed_out` | `mandatory` | 否 | 无 | 双方交易主体授权交易成员 | **路径 B Outbox**；幂等防重复 |
| `marketplace.transaction.completed.v1` | `trade.transaction_completed` | `mandatory` | 否 | 无 | 双方交易主体授权交易成员 | **路径 B Outbox**；标准重试 |
| `marketplace.transaction.cancelled.v1` | `trade.transaction_cancelled` | `mandatory` | 否 | 无 | 被通知对手方授权交易成员（明示取消发起方） | **路径 B Outbox**；标准重试 |
| `marketplace.transaction.expired.v1` | `trade.transaction_expired` | `mandatory` | 否 | 无 | 双方交易主体授权交易成员 | **路径 B Outbox**；幂等防重复 |
| `discussion.trade_topic.disputed.v1` | `trade.topic_disputed_warning` | `mandatory` | 否 | 无 | 该 Topic 下所有未完结交易的参与双方 | **路径 B Outbox**；高优先级推送 |
| `merchant.suspended.tx_warning.v1` | `trade.merchant_suspended_warning` | `mandatory` | 否 | 无 | 商家暂停前存量未完结交易的对手方 | **路径 B Outbox**；高优先级推送 |
| `marketplace.review.invited.v1` | `trade.review_invited` | **`trade_updates`** | **是** | **必须** | `Completed` 交易双方主体 | **路径 B Outbox**；退订即拦截不重试 |
| `marketplace.review.published_or_replied.v1` | `trade.review_or_reply_received` | **`trade_updates`** | **是** | **必须** | 被评价方（公开时）/ 原评价方（被回复时） | **路径 B Outbox**；退订即拦截不重试 |
| `moderation.report.submitted.v1` | `moderation.report_submitted` | `mandatory` | 否 | 无 | 举报人 | **路径 B Outbox**；标准重试 |
| `moderation.report.needs_info.v1` | `moderation.report_needs_info` | `mandatory` | 否 | 无 | 举报人 | **路径 B Outbox**；标准重试 |
| `moderation.report.status_updated.v1` | `moderation.report_status_updated` | `mandatory` | 否 | 无 | 举报人（严禁附审核笔记） | **路径 B Outbox**；标准重试 |
| `moderation.report.resolved.v1` | `moderation.report_resolved` | `mandatory` | 否 | 无 | 举报人（仅基本结论摘要） | **路径 B Outbox**；标准重试 |
| `moderation.governance.notified.v1` | `moderation.governance_action_notice` | `mandatory` | 否 | 无 | 受处置账号 / 商家 `Owner` | **路径 B Outbox**；标准重试 |
| `legal.policy.major_published.v1` | `legal.policy_major_update` | `mandatory` | 否 | 无 | 受影响用户 / 商家 `Owner` | **路径 B Outbox**；批量分片防突发拥塞 |
| `legal.policy.reaccept_reminded.v1` | `legal.policy_reacceptance_required` | `mandatory` | 否 | 无 | 尚未确认新版本的活跃操作主体 | **路径 B Outbox**；限频防骚扰 |
| `legal.privacy_request.submitted.v1` | `privacy.request_submitted` | `mandatory` | 否 | 无 | 申请人联系邮箱 | **路径 B Outbox**；标准重试 |
| `legal.privacy_request.verify.v1` | `privacy.verification_required` | `mandatory` | 否 | 无 | 申请人联系邮箱 | **路径 A 直发**（含短时效安全 Token） |
| `legal.privacy_request.updated.v1` | `privacy.request_status_updated` | `mandatory` | 否 | 无 | 申请人联系邮箱 | **路径 B Outbox**；标准重试 |
| `legal.privacy_export.ready.v1` | `privacy.export_ready` | `mandatory` | 否 | 无 | 申请人本人主邮箱 | **路径 B Outbox**；短时下载提醒 |
| `legal.privacy_export.expiring.v1` | `privacy.export_expiring` | `mandatory` | 否 | 无 | 申请人本人主邮箱 | **路径 B Outbox**；标准重试 |
| `legal.privacy_request.completed.v1` | `privacy.request_completed` | `mandatory` | 否 | 无 | 申请人联系邮箱 | **路径 B Outbox**；标准重试 |
| `legal.privacy_request.rejected.v1` | `privacy.request_rejected` | `mandatory` | 否 | 无 | 申请人联系邮箱 | **路径 B Outbox**；标准重试 |
| `legal.account_deletion.completed.v1` | `privacy.account_deletion_completed` | `mandatory` | 否 | 无 | 隐私删除请求申请人指定联系邮箱 | **路径 B Outbox**；发送后清除临时联系字段 |
| `notification.community.mention.v1` | `community.mention` | **`community_activity`** | **是** | **必须** | 被 `@提及` 激活 Member | **路径 B Outbox**；退订即拦截不重试 |
| `notification.reply_created` *(V1 兼容)* / `.reply.v1` | `community.topic_reply` | **`community_activity`** | **是** | **必须** | Topic 作者 | **路径 B Outbox**；退订即拦截不重试 |
| `notification.community.watch.v1` | `community.watch_reply` | **`community_activity`** | **是** | **必须** | Topic `Watch` 用户 | **路径 B Outbox**；退订即拦截不重试 |
| `notification.upvote_received` *(V1 兼容)* / `.upvote_agg.v1` | `community.upvote_aggregate` | **`community_activity`** | **是** | **必须** | 内容作者（经聚合窗口触发，不逐赞发邮件） | **路径 B Outbox**；退订即拦截不重试 |
