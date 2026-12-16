import {
  DEFAULT_LOCALE,
  formatDateTimeInZone,
  resolveLocaleOrDefault,
  type LanguageCode,
} from "@/shared/i18n";

export type EmailCategory =
  | "mandatory"
  | "community_activity"
  | "trade_updates"
  | "product_updates";

export type EmailDeliveryPath = "direct_a" | "outbox_b";

export const EMAIL_TEMPLATE_IDS = [
  // 3.1 账户与安全类 (9 unique templateIds covering scenarios #1-#10)
  "account.email_verification",
  "account.password_reset",
  "account.password_changed",
  "account.email_change_confirm",
  "account.email_change_alert",
  "account.email_change_completed",
  "account.oauth_github_bound",
  "account.oauth_github_unbound",
  "account.oauth_google_bound",
  "account.oauth_google_unbound",
  "account.deletion_or_privacy_completed",

  // 3.2 商家认证与企业管理类 (#11-#25)
  "merchant.application_submitted",
  "merchant.needs_information",
  "merchant.individual_verified",
  "merchant.business_verified",
  "merchant.application_rejected",
  "merchant.verification_expiring",
  "merchant.verification_expired",
  "merchant.withdrawn",
  "merchant.suspended",
  "merchant.member_invited",
  "merchant.member_invite_accepted",
  "merchant.member_role_changed",
  "merchant.member_revoked",
  "merchant.ownership_transfer_invited",
  "merchant.ownership_transfer_completed",

  // 3.3 交易意向与交易生命周期类 (#26-#44)
  "trade.intent_received",
  "trade.intent_accepted",
  "trade.intent_declined",
  "trade.intent_withdrawn",
  "trade.intent_expired",
  "trade.intent_closed_by_topic",
  "trade.progress_updated",
  "trade.contact_disclosed",
  "trade.completion_claimed",
  "trade.completion_claim_withdrawn",
  "trade.completion_claim_rejected",
  "trade.completion_claim_timed_out",
  "trade.transaction_completed",
  "trade.transaction_cancelled",
  "trade.transaction_expired",
  "trade.topic_disputed_warning",
  "trade.merchant_suspended_warning",
  "trade.review_invited",
  "trade.review_or_reply_received",

  // 3.4 举报与社区治理类 (#45-#49)
  "moderation.report_submitted",
  "moderation.report_needs_info",
  "moderation.report_status_updated",
  "moderation.report_resolved",
  "moderation.governance_action_notice",

  // 3.5 法律政策与隐私请求类 (#50-#59)
  "legal.policy_major_update",
  "legal.policy_reacceptance_required",
  "privacy.request_submitted",
  "privacy.verification_required",
  "privacy.request_status_updated",
  "privacy.export_ready",
  "privacy.export_expiring",
  "privacy.request_completed",
  "privacy.request_rejected",
  "privacy.account_deletion_completed",

  // 3.6 社区活动通知类 (#60-#63)
  "community.mention",
  "community.topic_reply",
  "community.watch_reply",
  "community.upvote_aggregate",
] as const;

export type EmailTemplateId = (typeof EMAIL_TEMPLATE_IDS)[number];

export interface EmailScenarioRouteMeta {
  scenarioNumber: number;
  scenarioKey: string;
  eventType: string;
  templateId: EmailTemplateId;
  category: EmailCategory;
  deliveryPath: EmailDeliveryPath;
  allowUnsubscribe: boolean;
  rfc8058Headers: boolean;
}

/**
 * 全部 65 项业务场景 → 64 个集中唯一 templateId 完整路由元数据矩阵。
 */
export const EMAIL_SCENARIO_ROUTES: readonly EmailScenarioRouteMeta[] = [
  { scenarioNumber: 1, scenarioKey: "register_verify", eventType: "identity.email_verification.requested.v1", templateId: "account.email_verification", category: "mandatory", deliveryPath: "direct_a", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 2, scenarioKey: "resend_verify", eventType: "identity.email_verification.requested.v1", templateId: "account.email_verification", category: "mandatory", deliveryPath: "direct_a", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 3, scenarioKey: "password_reset", eventType: "identity.password_reset.requested.v1", templateId: "account.password_reset", category: "mandatory", deliveryPath: "direct_a", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 4, scenarioKey: "password_changed", eventType: "identity.password.changed.v1", templateId: "account.password_changed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 5, scenarioKey: "email_change_confirm", eventType: "identity.email_change.requested.v1", templateId: "account.email_change_confirm", category: "mandatory", deliveryPath: "direct_a", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 6, scenarioKey: "email_change_alert", eventType: "identity.email_change.alert.v1", templateId: "account.email_change_alert", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 7, scenarioKey: "email_change_completed", eventType: "identity.email_change.completed.v1", templateId: "account.email_change_completed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 8, scenarioKey: "oauth_github_bound", eventType: "identity.oauth_github.bound.v1", templateId: "account.oauth_github_bound", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 9, scenarioKey: "oauth_github_unbound", eventType: "identity.oauth_github.unbound.v1", templateId: "account.oauth_github_unbound", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 64, scenarioKey: "oauth_google_bound", eventType: "identity.oauth_google.bound.v1", templateId: "account.oauth_google_bound", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 65, scenarioKey: "oauth_google_unbound", eventType: "identity.oauth_google.unbound.v1", templateId: "account.oauth_google_unbound", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 10, scenarioKey: "account_deletion_notice", eventType: "identity.account.deleted.v1", templateId: "account.deletion_or_privacy_completed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },

  { scenarioNumber: 11, scenarioKey: "merchant_app_submitted", eventType: "merchant.application.submitted.v1", templateId: "merchant.application_submitted", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 12, scenarioKey: "merchant_needs_info", eventType: "merchant.application.needs_info.v1", templateId: "merchant.needs_information", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 13, scenarioKey: "merchant_individual_verified", eventType: "merchant.verification.approved.individual.v1", templateId: "merchant.individual_verified", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 14, scenarioKey: "merchant_business_verified", eventType: "merchant.verification.approved.business.v1", templateId: "merchant.business_verified", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 15, scenarioKey: "merchant_app_rejected", eventType: "merchant.application.rejected.v1", templateId: "merchant.application_rejected", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 16, scenarioKey: "merchant_expiring", eventType: "merchant.verification.expiring.v1", templateId: "merchant.verification_expiring", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 17, scenarioKey: "merchant_expired", eventType: "merchant.status.expired.v1", templateId: "merchant.verification_expired", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 18, scenarioKey: "merchant_withdrawn", eventType: "merchant.status.withdrawn.v1", templateId: "merchant.withdrawn", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 19, scenarioKey: "merchant_suspended", eventType: "merchant.status.suspended.v1", templateId: "merchant.suspended", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 20, scenarioKey: "merchant_member_invited", eventType: "merchant.member.invited.v1", templateId: "merchant.member_invited", category: "mandatory", deliveryPath: "direct_a", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 21, scenarioKey: "merchant_member_invite_accepted", eventType: "merchant.member.invite_accepted.v1", templateId: "merchant.member_invite_accepted", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 22, scenarioKey: "merchant_member_role_changed", eventType: "merchant.member.role_changed.v1", templateId: "merchant.member_role_changed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 23, scenarioKey: "merchant_member_revoked", eventType: "merchant.member.revoked.v1", templateId: "merchant.member_revoked", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 24, scenarioKey: "merchant_owner_transfer_invited", eventType: "merchant.ownership_transfer.invited.v1", templateId: "merchant.ownership_transfer_invited", category: "mandatory", deliveryPath: "direct_a", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 25, scenarioKey: "merchant_owner_transfer_completed", eventType: "merchant.ownership_transfer.completed.v1", templateId: "merchant.ownership_transfer_completed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },

  { scenarioNumber: 26, scenarioKey: "trade_intent_received", eventType: "marketplace.intent.created.v1", templateId: "trade.intent_received", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 27, scenarioKey: "trade_intent_accepted", eventType: "marketplace.intent.accepted.v1", templateId: "trade.intent_accepted", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 28, scenarioKey: "trade_intent_declined", eventType: "marketplace.intent.declined.v1", templateId: "trade.intent_declined", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 29, scenarioKey: "trade_intent_withdrawn", eventType: "marketplace.intent.withdrawn.v1", templateId: "trade.intent_withdrawn", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 30, scenarioKey: "trade_intent_expired", eventType: "marketplace.intent.expired.v1", templateId: "trade.intent_expired", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 31, scenarioKey: "trade_intent_closed_by_topic", eventType: "marketplace.intent.closed_by_topic.v1", templateId: "trade.intent_closed_by_topic", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 32, scenarioKey: "trade_progress_updated", eventType: "marketplace.progress.created.v1", templateId: "trade.progress_updated", category: "trade_updates", deliveryPath: "outbox_b", allowUnsubscribe: true, rfc8058Headers: true },
  { scenarioNumber: 33, scenarioKey: "trade_contact_disclosed", eventType: "marketplace.contact.disclosed.v1", templateId: "trade.contact_disclosed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 34, scenarioKey: "trade_completion_claimed", eventType: "marketplace.completion.claimed.v1", templateId: "trade.completion_claimed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 35, scenarioKey: "trade_completion_withdrawn", eventType: "marketplace.completion.withdrawn.v1", templateId: "trade.completion_claim_withdrawn", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 36, scenarioKey: "trade_completion_rejected", eventType: "marketplace.completion.rejected.v1", templateId: "trade.completion_claim_rejected", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 37, scenarioKey: "trade_completion_timed_out", eventType: "marketplace.completion.timed_out.v1", templateId: "trade.completion_claim_timed_out", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 38, scenarioKey: "trade_transaction_completed", eventType: "marketplace.transaction.completed.v1", templateId: "trade.transaction_completed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 39, scenarioKey: "trade_transaction_cancelled", eventType: "marketplace.transaction.cancelled.v1", templateId: "trade.transaction_cancelled", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 40, scenarioKey: "trade_transaction_expired", eventType: "marketplace.transaction.expired.v1", templateId: "trade.transaction_expired", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 41, scenarioKey: "trade_topic_disputed_warning", eventType: "discussion.trade_topic.disputed.v1", templateId: "trade.topic_disputed_warning", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 42, scenarioKey: "trade_merchant_suspended_warning", eventType: "merchant.suspended.tx_warning.v1", templateId: "trade.merchant_suspended_warning", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 43, scenarioKey: "trade_review_invited", eventType: "marketplace.review.invited.v1", templateId: "trade.review_invited", category: "trade_updates", deliveryPath: "outbox_b", allowUnsubscribe: true, rfc8058Headers: true },
  { scenarioNumber: 44, scenarioKey: "trade_review_or_reply_received", eventType: "marketplace.review.published_or_replied.v1", templateId: "trade.review_or_reply_received", category: "trade_updates", deliveryPath: "outbox_b", allowUnsubscribe: true, rfc8058Headers: true },

  { scenarioNumber: 45, scenarioKey: "mod_report_submitted", eventType: "moderation.report.submitted.v1", templateId: "moderation.report_submitted", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 46, scenarioKey: "mod_report_needs_info", eventType: "moderation.report.needs_info.v1", templateId: "moderation.report_needs_info", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 47, scenarioKey: "mod_report_status_updated", eventType: "moderation.report.status_updated.v1", templateId: "moderation.report_status_updated", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 48, scenarioKey: "mod_report_resolved", eventType: "moderation.report.resolved.v1", templateId: "moderation.report_resolved", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 49, scenarioKey: "mod_governance_notice", eventType: "moderation.governance.notified.v1", templateId: "moderation.governance_action_notice", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },

  { scenarioNumber: 50, scenarioKey: "legal_policy_major_update", eventType: "legal.policy.major_published.v1", templateId: "legal.policy_major_update", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 51, scenarioKey: "legal_policy_reacceptance_required", eventType: "legal.policy.reaccept_reminded.v1", templateId: "legal.policy_reacceptance_required", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 52, scenarioKey: "privacy_request_submitted", eventType: "legal.privacy_request.submitted.v1", templateId: "privacy.request_submitted", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 53, scenarioKey: "privacy_verification_required", eventType: "legal.privacy_request.verify.v1", templateId: "privacy.verification_required", category: "mandatory", deliveryPath: "direct_a", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 54, scenarioKey: "privacy_request_status_updated", eventType: "legal.privacy_request.updated.v1", templateId: "privacy.request_status_updated", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 55, scenarioKey: "privacy_export_ready", eventType: "legal.privacy_export.ready.v1", templateId: "privacy.export_ready", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 56, scenarioKey: "privacy_export_expiring", eventType: "legal.privacy_export.expiring.v1", templateId: "privacy.export_expiring", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 57, scenarioKey: "privacy_request_completed", eventType: "legal.privacy_request.completed.v1", templateId: "privacy.request_completed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 58, scenarioKey: "privacy_request_rejected", eventType: "legal.privacy_request.rejected.v1", templateId: "privacy.request_rejected", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },
  { scenarioNumber: 59, scenarioKey: "privacy_account_deletion_completed", eventType: "legal.account_deletion.completed.v1", templateId: "privacy.account_deletion_completed", category: "mandatory", deliveryPath: "outbox_b", allowUnsubscribe: false, rfc8058Headers: false },

  { scenarioNumber: 60, scenarioKey: "community_mention", eventType: "notification.community.mention.v1", templateId: "community.mention", category: "community_activity", deliveryPath: "outbox_b", allowUnsubscribe: true, rfc8058Headers: true },
  { scenarioNumber: 61, scenarioKey: "community_topic_reply", eventType: "notification.community.reply.v1", templateId: "community.topic_reply", category: "community_activity", deliveryPath: "outbox_b", allowUnsubscribe: true, rfc8058Headers: true },
  { scenarioNumber: 62, scenarioKey: "community_watch_reply", eventType: "notification.community.watch.v1", templateId: "community.watch_reply", category: "community_activity", deliveryPath: "outbox_b", allowUnsubscribe: true, rfc8058Headers: true },
  { scenarioNumber: 63, scenarioKey: "community_upvote_aggregate", eventType: "notification.community.upvote_agg.v1", templateId: "community.upvote_aggregate", category: "community_activity", deliveryPath: "outbox_b", allowUnsubscribe: true, rfc8058Headers: true },
];

export type EmailTemplateVariables = Record<string, string | number | boolean | undefined>;

export interface LocalizedEmailTemplateSpec {
  subject: string;
  heading: string;
  bodyLines: string[];
  actionLabel?: string;
  actionUrlKey?: string;
  footnote?: string;
}

export interface EmailTemplateDefinition {
  templateId: EmailTemplateId;
  category: EmailCategory;
  deliveryPath: EmailDeliveryPath;
  requiredVars: readonly string[];
  zhCN: LocalizedEmailTemplateSpec;
  en?: Partial<LocalizedEmailTemplateSpec>;
}

const TEMPLATE_BY_ID = new Map<EmailTemplateId, EmailTemplateDefinition>();

function defineTemplate(def: EmailTemplateDefinition): void {
  TEMPLATE_BY_ID.set(def.templateId, def);
}

// =====================================================================
// 3.1 账户与安全类（9 个集中唯一模板覆盖 #1–#10 场景）
// =====================================================================
defineTemplate({
  templateId: "account.email_verification",
  category: "mandatory",
  deliveryPath: "direct_a",
  requiredVars: ["username", "verifyUrl", "expiresInMinutes"],
  zhCN: {
    subject: "请验证您的 HelloPit 邮箱",
    heading: "验证您的邮箱地址",
    bodyLines: [
      "您好 {{username}}，",
      "请点击下方按钮或访问验证链接完成邮箱确认（{{expiresInMinutes}} 分钟内有效）：",
      "{{verifyUrl}}",
      "如非本人操作，请忽略此邮件，您的账号不会被激活。",
    ],
    actionLabel: "验证邮箱地址",
    actionUrlKey: "verifyUrl",
    footnote: "为保障安全，此一次性链接仅可使用一次。",
  },
  en: {
    subject: "Verify your HelloPit email address",
    heading: "Verify your email address",
    bodyLines: [
      "Hello {{username}},",
      "Please verify your email address using the link below (valid for {{expiresInMinutes}} minutes):",
      "{{verifyUrl}}",
      "If you did not request this, you can safely ignore this message.",
    ],
    actionLabel: "Verify email",
    actionUrlKey: "verifyUrl",
    footnote: "For your security, this one-time verification link can only be used once.",
  },
});

defineTemplate({
  templateId: "account.password_reset",
  category: "mandatory",
  deliveryPath: "direct_a",
  requiredVars: ["username", "resetUrl", "expiresInMinutes"],
  zhCN: {
    subject: "HelloPit 密码重置指引",
    heading: "重置账户登录密码",
    bodyLines: [
      "您好 {{username}}，",
      "我们收到了您的密码重置请求。请在 {{expiresInMinutes}} 分钟内访问以下一次性链接设置新密码：",
      "{{resetUrl}}",
      "若非本人操作，请立即忽略此邮件并检查账号安全。",
    ],
    actionLabel: "设置新密码",
    actionUrlKey: "resetUrl",
  },
  en: {
    subject: "HelloPit password reset instructions",
    heading: "Reset your account password",
    bodyLines: [
      "Hello {{username}},",
      "Use the one-time link below within {{expiresInMinutes}} minutes to choose a new password:",
      "{{resetUrl}}",
      "If you did not request a password reset, please ignore this email.",
    ],
    actionLabel: "Reset password",
    actionUrlKey: "resetUrl",
  },
});

defineTemplate({
  templateId: "account.password_changed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["username", "changedAtFormatted", "settingsSecurityUrl"],
  zhCN: {
    subject: "您的 HelloPit 账户密码已修改",
    heading: "账户密码变更安全通知",
    bodyLines: [
      "您好 {{username}}，",
      "您的 HelloPit 登录密码已于 {{changedAtFormatted}} 成功修改。",
      "若非本人操作，请立即前往账户安全中心检查凭据并撤销异常会话：",
      "{{settingsSecurityUrl}}",
    ],
    actionLabel: "查看账户安全",
    actionUrlKey: "settingsSecurityUrl",
  },
  en: {
    subject: "Your HelloPit password has been changed",
    heading: "Security notice: password updated",
    bodyLines: [
      "Hello {{username}},",
      "Your HelloPit password was changed at {{changedAtFormatted}}.",
      "If you did not perform this change, open security settings immediately:",
      "{{settingsSecurityUrl}}",
    ],
    actionLabel: "Review security settings",
    actionUrlKey: "settingsSecurityUrl",
  },
});

defineTemplate({
  templateId: "account.email_change_confirm",
  category: "mandatory",
  deliveryPath: "direct_a",
  requiredVars: ["username", "newEmail", "confirmUrl", "expiresInMinutes"],
  zhCN: {
    subject: "请确认更换您的 HelloPit 绑定邮箱",
    heading: "确认更换绑定邮箱",
    bodyLines: [
      "您好 {{username}}，",
      "请访问以下链接确认将您的 HelloPit 主邮箱更换为 {{newEmail}}（{{expiresInMinutes}} 分钟内有效）：",
      "{{confirmUrl}}",
      "确认完成前，您的原邮箱与当前会话保持有效。",
    ],
    actionLabel: "确认更换邮箱",
    actionUrlKey: "confirmUrl",
  },
  en: {
    subject: "Confirm your new HelloPit email address",
    heading: "Confirm email address change",
    bodyLines: [
      "Hello {{username}},",
      "Confirm changing your HelloPit primary email to {{newEmail}} within {{expiresInMinutes}} minutes:",
      "{{confirmUrl}}",
      "Your current email and active sessions remain valid until confirmed.",
    ],
    actionLabel: "Confirm email change",
    actionUrlKey: "confirmUrl",
  },
});

defineTemplate({
  templateId: "account.email_change_alert",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["username", "pendingEmailMasked", "requestedAtFormatted", "securityUrl"],
  zhCN: {
    subject: "[安全提醒] 您的 HelloPit 账户正在申请更换绑定邮箱",
    heading: "原邮箱换绑安全告警",
    bodyLines: [
      "您好 {{username}}，",
      "您的账户于 {{requestedAtFormatted}} 提交了将主邮箱更换为 {{pendingEmailMasked}} 的申请。",
      "若非本人操作，请立即前往安全设置修改密码并检查会话：",
      "{{securityUrl}}",
    ],
    actionLabel: "前往安全中心",
    actionUrlKey: "securityUrl",
  },
  en: {
    subject: "[Security Alert] Email change requested for your HelloPit account",
    heading: "Security notice for email change",
    bodyLines: [
      "Hello {{username}},",
      "A request to change your account email to {{pendingEmailMasked}} was initiated at {{requestedAtFormatted}}.",
      "If this wasn't you, secure your account immediately:",
      "{{securityUrl}}",
    ],
    actionLabel: "Open security settings",
    actionUrlKey: "securityUrl",
  },
});

defineTemplate({
  templateId: "account.email_change_completed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["username", "updatedAtFormatted", "settingsUrl"],
  zhCN: {
    subject: "您的 HelloPit 绑定邮箱已更换完成",
    heading: "绑定邮箱更新完成",
    bodyLines: [
      "您好 {{username}}，",
      "您的 HelloPit 主邮箱已于 {{updatedAtFormatted}} 更新完成。",
      "查看或管理账号设置：{{settingsUrl}}",
    ],
    actionLabel: "查看账户设置",
    actionUrlKey: "settingsUrl",
  },
  en: {
    subject: "Your HelloPit email address has been updated",
    heading: "Primary email updated",
    bodyLines: [
      "Hello {{username}},",
      "Your HelloPit primary email was updated at {{updatedAtFormatted}}.",
      "Review your account settings: {{settingsUrl}}",
    ],
    actionLabel: "Account settings",
    actionUrlKey: "settingsUrl",
  },
});

defineTemplate({
  templateId: "account.oauth_github_bound",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["username", "githubLogin", "boundAtFormatted", "securityUrl"],
  zhCN: {
    subject: "您的账户已绑定 GitHub 登录凭据",
    heading: "GitHub 凭据绑定通知",
    bodyLines: [
      "您好 {{username}}，",
      "您的账户已于 {{boundAtFormatted}} 绑定 GitHub 账号 @{{githubLogin}}。",
      "管理登录凭据：{{securityUrl}}",
    ],
    actionLabel: "管理凭据",
    actionUrlKey: "securityUrl",
  },
  en: {
    subject: "GitHub credential linked to your HelloPit account",
    heading: "GitHub sign-in linked",
    bodyLines: [
      "Hello {{username}},",
      "GitHub account @{{githubLogin}} was linked to your account at {{boundAtFormatted}}.",
      "Manage credentials: {{securityUrl}}",
    ],
    actionLabel: "Manage credentials",
    actionUrlKey: "securityUrl",
  },
});

defineTemplate({
  templateId: "account.oauth_github_unbound",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["username", "githubLogin", "unboundAtFormatted", "securityUrl"],
  zhCN: {
    subject: "您的账户已解绑 GitHub 登录凭据",
    heading: "GitHub 凭据解绑通知",
    bodyLines: [
      "您好 {{username}}，",
      "您的账户已于 {{unboundAtFormatted}} 解绑 GitHub 账号 @{{githubLogin}}。",
      "若非本人操作，请立即访问安全中心：{{securityUrl}}",
    ],
    actionLabel: "查看账户安全",
    actionUrlKey: "securityUrl",
  },
  en: {
    subject: "GitHub credential unlinked from your HelloPit account",
    heading: "GitHub sign-in unlinked",
    bodyLines: [
      "Hello {{username}},",
      "GitHub account @{{githubLogin}} was unlinked from your account at {{unboundAtFormatted}}.",
      "Review security settings: {{securityUrl}}",
    ],
    actionLabel: "Review security settings",
    actionUrlKey: "securityUrl",
  },
});

defineTemplate({
  templateId: "account.oauth_google_bound",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["username", "googleAccountLabel", "boundAtFormatted", "securityUrl"],
  zhCN: {
    subject: "您的账户已绑定 Google 登录凭据",
    heading: "Google 凭据绑定通知",
    bodyLines: [
      "您好 {{username}}，",
      "您的账户已于 {{boundAtFormatted}} 绑定 Google 账号（{{googleAccountLabel}}）。",
      "管理登录凭据：{{securityUrl}}",
    ],
    actionLabel: "管理凭据",
    actionUrlKey: "securityUrl",
  },
  en: {
    subject: "Google credential linked to your HelloPit account",
    heading: "Google sign-in linked",
    bodyLines: [
      "Hello {{username}},",
      "Google account ({{googleAccountLabel}}) was linked to your account at {{boundAtFormatted}}.",
      "Manage credentials: {{securityUrl}}",
    ],
    actionLabel: "Manage credentials",
    actionUrlKey: "securityUrl",
  },
});

defineTemplate({
  templateId: "account.oauth_google_unbound",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["username", "googleAccountLabel", "unboundAtFormatted", "securityUrl"],
  zhCN: {
    subject: "您的账户已解绑 Google 登录凭据",
    heading: "Google 凭据解绑通知",
    bodyLines: [
      "您好 {{username}}，",
      "您的账户已于 {{unboundAtFormatted}} 解绑 Google 账号（{{googleAccountLabel}}）。",
      "若非本人操作，请立即访问安全中心：{{securityUrl}}",
    ],
    actionLabel: "查看账户安全",
    actionUrlKey: "securityUrl",
  },
  en: {
    subject: "Google credential unlinked from your HelloPit account",
    heading: "Google sign-in unlinked",
    bodyLines: [
      "Hello {{username}},",
      "Google account ({{googleAccountLabel}}) was unlinked from your account at {{unboundAtFormatted}}.",
      "Review security settings: {{securityUrl}}",
    ],
    actionLabel: "Review security settings",
    actionUrlKey: "securityUrl",
  },
});

defineTemplate({
  templateId: "account.deletion_or_privacy_completed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "outcomeSummary", "completedAtFormatted"],
  zhCN: {
    subject: "账户注销或隐私请求已处理完成（{{requestPublicId}}）",
    heading: "账号与隐私处置完成通知",
    bodyLines: [
      "编号 {{requestPublicId}} 的账户或隐私请求已于 {{completedAtFormatted}} 处理完成。",
      "处理结果摘要：{{outcomeSummary}}",
      "根据适用政策保留的法定审计数据除外，其余关联个人资料已执行匿名化或删除处理。",
    ],
  },
  en: {
    subject: "Account deletion or privacy request completed ({{requestPublicId}})",
    heading: "Account & privacy request completed",
    bodyLines: [
      "Your request ({{requestPublicId}}) was completed at {{completedAtFormatted}}.",
      "Outcome summary: {{outcomeSummary}}",
      "Personal profile data has been deleted or pseudonymized subject to statutory retention obligations.",
    ],
  },
});

// =====================================================================
// 3.2 商家认证与企业管理类（#11–#25）
// =====================================================================
defineTemplate({
  templateId: "merchant.application_submitted",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "merchantType", "applicationPublicId", "merchantCenterUrl"],
  zhCN: {
    subject: "商家认证申请已受理：{{merchantDisplayName}}",
    heading: "商家认证申请已提交",
    bodyLines: [
      "商家「{{merchantDisplayName}}」（类型：{{merchantType}}）的认证申请（{{applicationPublicId}}）已成功提交审核。",
      "查看审核进度：{{merchantCenterUrl}}",
    ],
    actionLabel: "查看认证进度",
    actionUrlKey: "merchantCenterUrl",
  },
  en: {
    subject: "Merchant verification application submitted: {{merchantDisplayName}}",
    heading: "Verification application received",
    bodyLines: [
      "Verification application {{applicationPublicId}} for {{merchantDisplayName}} ({{merchantType}}) has been submitted.",
      "Track status: {{merchantCenterUrl}}",
    ],
    actionLabel: "View status",
    actionUrlKey: "merchantCenterUrl",
  },
});

defineTemplate({
  templateId: "merchant.needs_information",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "applicationPublicId", "actionSummary", "merchantCenterUrl"],
  zhCN: {
    subject: "您的商家认证申请需要补充材料（{{applicationPublicId}}）",
    heading: "请补充商家认证材料",
    bodyLines: [
      "商家「{{merchantDisplayName}}」的申请（{{applicationPublicId}}）需要补充信息：",
      "{{actionSummary}}",
      "请登录后前往商家中心上传或更新材料：{{merchantCenterUrl}}",
    ],
    actionLabel: "补充认证材料",
    actionUrlKey: "merchantCenterUrl",
  },
  en: {
    subject: "Additional information required for merchant verification ({{applicationPublicId}})",
    heading: "Verification needs more details",
    bodyLines: [
      "Your application ({{applicationPublicId}}) for {{merchantDisplayName}} requires additional details:",
      "{{actionSummary}}",
      "Please submit updates in the Merchant Center: {{merchantCenterUrl}}",
    ],
    actionLabel: "Update application",
    actionUrlKey: "merchantCenterUrl",
  },
});

defineTemplate({
  templateId: "merchant.individual_verified",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "verifiedAtFormatted", "expiresAtFormatted", "merchantProfileUrl"],
  zhCN: {
    subject: "个人商家主体核验通过：{{merchantDisplayName}}",
    heading: "个人商家认证已通过",
    bodyLines: [
      "恭喜，个人商家「{{merchantDisplayName}}」已于 {{verifiedAtFormatted}} 完成平台主体核验。",
      "当前核验有效期至：{{expiresAtFormatted}}。",
      "注意：商家核验仅确认主体真实性，不代表平台对商品、服务或履约提供担保，亦不改变账号社区信任等级（TL）。",
      "访问商家主页：{{merchantProfileUrl}}",
    ],
    actionLabel: "查看商家主页",
    actionUrlKey: "merchantProfileUrl",
  },
  en: {
    subject: "Individual merchant verified: {{merchantDisplayName}}",
    heading: "Individual merchant verification approved",
    bodyLines: [
      "Individual merchant {{merchantDisplayName}} passed identity verification at {{verifiedAtFormatted}}.",
      "Verification valid until: {{expiresAtFormatted}}.",
      "Verification does not change your account Trust Level or imply platform escrow/warranty.",
      "Merchant profile: {{merchantProfileUrl}}",
    ],
    actionLabel: "View merchant profile",
    actionUrlKey: "merchantProfileUrl",
  },
});

defineTemplate({
  templateId: "merchant.business_verified",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "verifiedAtFormatted", "expiresAtFormatted", "merchantProfileUrl"],
  zhCN: {
    subject: "企业商家主体核验通过：{{merchantDisplayName}}",
    heading: "企业商家认证已通过",
    bodyLines: [
      "企业商家「{{merchantDisplayName}}」已于 {{verifiedAtFormatted}} 完成组织主体核验。",
      "当前核验有效期至：{{expiresAtFormatted}}。",
      "注意：商家认证仅确认主体材料核验结果，不代表平台提供交易担保或提升账号 Trust Level。",
      "访问商家主页：{{merchantProfileUrl}}",
    ],
    actionLabel: "查看商家主页",
    actionUrlKey: "merchantProfileUrl",
  },
  en: {
    subject: "Business merchant verified: {{merchantDisplayName}}",
    heading: "Business merchant verification approved",
    bodyLines: [
      "Business merchant {{merchantDisplayName}} passed entity verification at {{verifiedAtFormatted}}.",
      "Verification valid until: {{expiresAtFormatted}}.",
      "View merchant profile: {{merchantProfileUrl}}",
    ],
    actionLabel: "View merchant profile",
    actionUrlKey: "merchantProfileUrl",
  },
});

defineTemplate({
  templateId: "merchant.application_rejected",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "applicationPublicId", "rejectionReasonSummary", "canReapply", "merchantCenterUrl"],
  zhCN: {
    subject: "商家认证申请未通过（{{applicationPublicId}}）",
    heading: "商家认证申请结果通知",
    bodyLines: [
      "商家「{{merchantDisplayName}}」的申请（{{applicationPublicId}}）未能通过审核。",
      "原因说明：{{rejectionReasonSummary}}",
      "是否可重新提交：{{canReapply}}",
      "查看详情：{{merchantCenterUrl}}",
    ],
    actionLabel: "查看审核详情",
    actionUrlKey: "merchantCenterUrl",
  },
  en: {
    subject: "Merchant verification application not approved ({{applicationPublicId}})",
    heading: "Merchant verification decision",
    bodyLines: [
      "Application {{applicationPublicId}} for {{merchantDisplayName}} was not approved.",
      "Reason: {{rejectionReasonSummary}}",
      "Reapplication allowed: {{canReapply}}",
      "Details: {{merchantCenterUrl}}",
    ],
    actionLabel: "View details",
    actionUrlKey: "merchantCenterUrl",
  },
});

defineTemplate({
  templateId: "merchant.verification_expiring",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "expiresAtFormatted", "renewUrl"],
  zhCN: {
    subject: "提醒：商家「{{merchantDisplayName}}」认证即将到期",
    heading: "商家认证到期前提醒",
    bodyLines: [
      "商家「{{merchantDisplayName}}」的主体认证将于 {{expiresAtFormatted}} 到期。",
      "请及时提交复审续期材料，以免过期后暂停新的 Trade Topic 与交易意向受理权限：",
      "{{renewUrl}}",
    ],
    actionLabel: "前往续期认证",
    actionUrlKey: "renewUrl",
  },
  en: {
    subject: "Reminder: Merchant verification expiring for {{merchantDisplayName}}",
    heading: "Merchant verification expiring soon",
    bodyLines: [
      "Verification for {{merchantDisplayName}} will expire at {{expiresAtFormatted}}.",
      "Please submit renewal materials in advance: {{renewUrl}}",
    ],
    actionLabel: "Renew verification",
    actionUrlKey: "renewUrl",
  },
});

defineTemplate({
  templateId: "merchant.verification_expired",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "expiredAtFormatted", "renewUrl"],
  zhCN: {
    subject: "商家「{{merchantDisplayName}}」认证已过期",
    heading: "商家认证已到期通知",
    bodyLines: [
      "商家「{{merchantDisplayName}}」的主体认证已于 {{expiredAtFormatted}} 到期，系统已转为 Expired 状态。",
      "未完结存量交易记录仍可正常推进或结束，但新发布 Trade Topic 与接受新意向通道已关闭。",
      "重新认证：{{renewUrl}}",
    ],
    actionLabel: "重新提交认证",
    actionUrlKey: "renewUrl",
  },
  en: {
    subject: "Merchant verification expired: {{merchantDisplayName}}",
    heading: "Merchant verification has expired",
    bodyLines: [
      "Verification for {{merchantDisplayName}} expired at {{expiredAtFormatted}}.",
      "Existing in-progress transactions remain accessible, while new merchant Trade Topics and intents are paused.",
      "Renew verification: {{renewUrl}}",
    ],
    actionLabel: "Submit renewal",
    actionUrlKey: "renewUrl",
  },
});

defineTemplate({
  templateId: "merchant.withdrawn",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "withdrawnAtFormatted", "merchantCenterUrl"],
  zhCN: {
    subject: "商家「{{merchantDisplayName}}」已主动退出商家身份",
    heading: "商家主动退出确认通知",
    bodyLines: [
      "商家「{{merchantDisplayName}}」已于 {{withdrawnAtFormatted}} 完成主动退出（Withdrawn）。",
      "已终止商家发帖与新交易意向接收；既有历史记录与存量交易仍按规则留存。",
      "商家中心：{{merchantCenterUrl}}",
    ],
    actionLabel: "查看商家中心",
    actionUrlKey: "merchantCenterUrl",
  },
  en: {
    subject: "Merchant status withdrawn: {{merchantDisplayName}}",
    heading: "Merchant withdrawal confirmed",
    bodyLines: [
      "Merchant {{merchantDisplayName}} transitioned to Withdrawn status at {{withdrawnAtFormatted}}.",
      "Merchant Center: {{merchantCenterUrl}}",
    ],
    actionLabel: "Merchant Center",
    actionUrlKey: "merchantCenterUrl",
  },
});

defineTemplate({
  templateId: "merchant.suspended",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "reasonSummary", "suspendedAtFormatted", "supportUrl"],
  zhCN: {
    subject: "[重要治理通知] 商家「{{merchantDisplayName}}」已被平台暂停资格",
    heading: "商家资格暂停通知",
    bodyLines: [
      "商家「{{merchantDisplayName}}」已于 {{suspendedAtFormatted}} 被平台置为暂停状态（Suspended）。",
      "处置原因：{{reasonSummary}}",
      "暂停期间商家通道及新增交易操作已冻结，未完结交易对手方将收到独立风险警示并保留主动终止交易记录权限。",
      "申诉或帮助入口：{{supportUrl}}",
    ],
    actionLabel: "查看说明与支持",
    actionUrlKey: "supportUrl",
  },
  en: {
    subject: "[Governance Notice] Merchant suspended: {{merchantDisplayName}}",
    heading: "Merchant status suspended",
    bodyLines: [
      "Merchant {{merchantDisplayName}} was placed under Suspended status at {{suspendedAtFormatted}}.",
      "Summary: {{reasonSummary}}",
      "Support & appeal entry: {{supportUrl}}",
    ],
    actionLabel: "Support entry",
    actionUrlKey: "supportUrl",
  },
});

defineTemplate({
  templateId: "merchant.member_invited",
  category: "mandatory",
  deliveryPath: "direct_a",
  requiredVars: ["merchantDisplayName", "assignedRole", "inviterUsername", "inviteAcceptUrl", "expiresAtFormatted"],
  zhCN: {
    subject: "@{{inviterUsername}} 邀请您加入企业商家「{{merchantDisplayName}}」",
    heading: "企业商家成员邀请",
    bodyLines: [
      "@{{inviterUsername}} 邀请您以「{{assignedRole}}」身份加入企业商家「{{merchantDisplayName}}」。",
      "请于 {{expiresAtFormatted}} 前访问以下一次性邀请链接确认接受：",
      "{{inviteAcceptUrl}}",
      "如不了解此邀请，请直接忽略本邮件。",
    ],
    actionLabel: "查看并接受邀请",
    actionUrlKey: "inviteAcceptUrl",
  },
  en: {
    subject: "@{{inviterUsername}} invited you to join {{merchantDisplayName}}",
    heading: "Business merchant team invitation",
    bodyLines: [
      "@{{inviterUsername}} invited you to join {{merchantDisplayName}} with role {{assignedRole}}.",
      "Accept invitation before {{expiresAtFormatted}}:",
      "{{inviteAcceptUrl}}",
    ],
    actionLabel: "Review invitation",
    actionUrlKey: "inviteAcceptUrl",
  },
});

defineTemplate({
  templateId: "merchant.member_invite_accepted",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "memberUsername", "assignedRole", "acceptedAtFormatted"],
  zhCN: {
    subject: "@{{memberUsername}} 已接受邀请加入「{{merchantDisplayName}}」",
    heading: "成员已加入企业商家团队",
    bodyLines: [
      "用户 @{{memberUsername}} 已于 {{acceptedAtFormatted}} 接受邀请并加入「{{merchantDisplayName}}」，担任角色：{{assignedRole}}。",
    ],
  },
  en: {
    subject: "@{{memberUsername}} joined {{merchantDisplayName}}",
    heading: "Team member joined",
    bodyLines: [
      "@{{memberUsername}} accepted the invitation to {{merchantDisplayName}} as {{assignedRole}} at {{acceptedAtFormatted}}.",
    ],
  },
});

defineTemplate({
  templateId: "merchant.member_role_changed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "memberUsername", "previousRole", "nextRole", "changedAtFormatted"],
  zhCN: {
    subject: "企业商家「{{merchantDisplayName}}」成员权限变更通知",
    heading: "团队角色权限已变更",
    bodyLines: [
      "商家「{{merchantDisplayName}}」内成员 @{{memberUsername}} 的权限已于 {{changedAtFormatted}} 从 {{previousRole}} 调整为 {{nextRole}}。",
      "说明：Editor 角色不具备交易操作与联系方式查看权。",
    ],
  },
  en: {
    subject: "Role updated in {{merchantDisplayName}}",
    heading: "Team role changed",
    bodyLines: [
      "Member @{{memberUsername}} in {{merchantDisplayName}} changed from {{previousRole}} to {{nextRole}} at {{changedAtFormatted}}.",
    ],
  },
});

defineTemplate({
  templateId: "merchant.member_revoked",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "revokedAtFormatted"],
  zhCN: {
    subject: "您已被移出企业商家「{{merchantDisplayName}}」团队",
    heading: "团队授权已撤销通知",
    bodyLines: [
      "您在企业商家「{{merchantDisplayName}}」的授权成员资格已于 {{revokedAtFormatted}} 被撤销。",
      "撤销即时生效，您将不再能够代表该商家发布内容或访问其名下任何交易详情。",
    ],
  },
  en: {
    subject: "Your membership in {{merchantDisplayName}} was revoked",
    heading: "Team access revoked",
    bodyLines: [
      "Your team membership in {{merchantDisplayName}} was revoked at {{revokedAtFormatted}}. Access has been terminated immediately.",
    ],
  },
});

defineTemplate({
  templateId: "merchant.ownership_transfer_invited",
  category: "mandatory",
  deliveryPath: "direct_a",
  requiredVars: ["merchantDisplayName", "currentOwnerUsername", "transferAcceptUrl", "expiresAtFormatted"],
  zhCN: {
    subject: "企业商家「{{merchantDisplayName}}」Owner 所有权转移邀请",
    heading: "商家 Owner 权限转移确认",
    bodyLines: [
      "当前 Owner @{{currentOwnerUsername}} 发起将企业商家「{{merchantDisplayName}}」的 Owner 权限转移给您。",
      "请先完成身份重验证并在 {{expiresAtFormatted}} 前访问以下一次性链接确认接收：",
      "{{transferAcceptUrl}}",
    ],
    actionLabel: "确认接收 Owner 权限",
    actionUrlKey: "transferAcceptUrl",
  },
  en: {
    subject: "Owner transfer invitation for {{merchantDisplayName}}",
    heading: "Merchant ownership transfer invitation",
    bodyLines: [
      "Current owner @{{currentOwnerUsername}} initiated transferring ownership of {{merchantDisplayName}} to you.",
      "Review and accept before {{expiresAtFormatted}}:",
      "{{transferAcceptUrl}}",
    ],
    actionLabel: "Review ownership transfer",
    actionUrlKey: "transferAcceptUrl",
  },
});

defineTemplate({
  templateId: "merchant.ownership_transfer_completed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "previousOwnerUsername", "newOwnerUsername", "completedAtFormatted"],
  zhCN: {
    subject: "企业商家「{{merchantDisplayName}}」Owner 转移已完成",
    heading: "商家 Owner 权限转移完成",
    bodyLines: [
      "企业商家「{{merchantDisplayName}}」的平台 Owner 已于 {{completedAtFormatted}} 由 @{{previousOwnerUsername}} 正式转移至 @{{newOwnerUsername}}。",
      "原 Owner 已按规则自动降级。",
    ],
  },
  en: {
    subject: "Ownership transfer completed for {{merchantDisplayName}}",
    heading: "Ownership transfer completed",
    bodyLines: [
      "Ownership of {{merchantDisplayName}} was transferred from @{{previousOwnerUsername}} to @{{newOwnerUsername}} at {{completedAtFormatted}}.",
    ],
  },
});

// =====================================================================
// 3.3 交易意向与交易生命周期类（#26–#44，严格不含私密联系方式或 Progress 原文）
// =====================================================================
defineTemplate({
  templateId: "trade.intent_received",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "intentPublicId", "requesterDisplayName", "intentUrl"],
  zhCN: {
    subject: "收到新的交易意向（{{intentPublicId}}）：{{topicTitle}}",
    heading: "收到新的交易意向",
    bodyLines: [
      "交易帖「{{topicTitle}}」收到来自「{{requesterDisplayName}}」的新交易意向（{{intentPublicId}}）。",
      "意向尚未成立为正式交易记录，请登录后决定是否接受：",
      "{{intentUrl}}",
    ],
    actionLabel: "处理交易意向",
    actionUrlKey: "intentUrl",
  },
  en: {
    subject: "New trade intent received ({{intentPublicId}}): {{topicTitle}}",
    heading: "New Trade Intent",
    bodyLines: [
      "{{requesterDisplayName}} submitted trade intent {{intentPublicId}} for \"{{topicTitle}}\".",
      "Sign in to accept or decline: {{intentUrl}}",
    ],
    actionLabel: "Review intent",
    actionUrlKey: "intentUrl",
  },
});

defineTemplate({
  templateId: "trade.intent_accepted",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "transactionPublicId", "transactionUrl"],
  zhCN: {
    subject: "您的交易意向已被接受，交易记录已建立（{{transactionPublicId}}）",
    heading: "交易记录已建立（进行中）",
    bodyLines: [
      "围绕帖子「{{topicTitle}}」的交易意向已被发帖方接受，正式建立轻量交易记录 {{transactionPublicId}}。",
      "提醒：HelloPit 不提供资金托管或交易担保。请前往受控交易页进一步对接：",
      "{{transactionUrl}}",
    ],
    actionLabel: "打开交易工作台",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Your trade intent was accepted ({{transactionPublicId}})",
    heading: "Trade Transaction created",
    bodyLines: [
      "Your trade intent on \"{{topicTitle}}\" was accepted. Transaction {{transactionPublicId}} is now InProgress.",
      "Open transaction workspace: {{transactionUrl}}",
    ],
    actionLabel: "Open transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.intent_declined",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "intentPublicId", "declineReasonSummary", "topicUrl"],
  zhCN: {
    subject: "交易意向未被接受（{{intentPublicId}}）",
    heading: "交易意向已被拒绝",
    bodyLines: [
      "您在帖子「{{topicTitle}}」发起的交易意向（{{intentPublicId}}）未被对方接受。",
      "说明：{{declineReasonSummary}}",
      "返回交易帖：{{topicUrl}}",
    ],
    actionLabel: "查看原帖",
    actionUrlKey: "topicUrl",
  },
  en: {
    subject: "Trade intent declined ({{intentPublicId}})",
    heading: "Trade Intent declined",
    bodyLines: [
      "Your trade intent {{intentPublicId}} for \"{{topicTitle}}\" was declined.",
      "Note: {{declineReasonSummary}}",
      "View topic: {{topicUrl}}",
    ],
    actionLabel: "View topic",
    actionUrlKey: "topicUrl",
  },
});

defineTemplate({
  templateId: "trade.intent_withdrawn",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "intentPublicId", "topicUrl"],
  zhCN: {
    subject: "交易意向已被发起方撤回（{{intentPublicId}}）",
    heading: "交易意向已撤回",
    bodyLines: [
      "帖子「{{topicTitle}}」下的待处理交易意向（{{intentPublicId}}）已被发起方主动撤回。",
      "查看帖子：{{topicUrl}}",
    ],
    actionLabel: "查看原帖",
    actionUrlKey: "topicUrl",
  },
  en: {
    subject: "Trade intent withdrawn ({{intentPublicId}})",
    heading: "Trade Intent withdrawn",
    bodyLines: [
      "Pending trade intent {{intentPublicId}} on \"{{topicTitle}}\" was withdrawn by the requester.",
      "View topic: {{topicUrl}}",
    ],
    actionLabel: "View topic",
    actionUrlKey: "topicUrl",
  },
});

defineTemplate({
  templateId: "trade.intent_expired",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "intentPublicId", "expiredAtFormatted", "topicUrl"],
  zhCN: {
    subject: "交易意向已超时自动过期（{{intentPublicId}}）",
    heading: "交易意向已自动过期",
    bodyLines: [
      "帖子「{{topicTitle}}」下的待处理交易意向（{{intentPublicId}}）已于 {{expiredAtFormatted}} 因超过处理期限自动过期。",
      "若双方仍有意向且原交易帖处于进行中状态，可重新发起交易意向：{{topicUrl}}",
    ],
    actionLabel: "查看原帖",
    actionUrlKey: "topicUrl",
  },
  en: {
    subject: "Trade intent expired ({{intentPublicId}})",
    heading: "Trade Intent expired",
    bodyLines: [
      "Pending trade intent {{intentPublicId}} on \"{{topicTitle}}\" expired at {{expiredAtFormatted}}.",
      "Topic link: {{topicUrl}}",
    ],
    actionLabel: "View topic",
    actionUrlKey: "topicUrl",
  },
});

defineTemplate({
  templateId: "trade.intent_closed_by_topic",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "intentPublicId", "topicClosedReason", "topicUrl"],
  zhCN: {
    subject: "交易意向因原帖关闭而失效（{{intentPublicId}}）",
    heading: "交易意向已随帖子关闭而失效",
    bodyLines: [
      "原交易帖「{{topicTitle}}」状态发生变更（原因：{{topicClosedReason}}），您的待处理意向 {{intentPublicId}} 已自动失效。",
      "查看原帖：{{topicUrl}}",
    ],
    actionLabel: "查看原帖",
    actionUrlKey: "topicUrl",
  },
  en: {
    subject: "Trade intent closed by topic ({{intentPublicId}})",
    heading: "Trade Intent closed",
    bodyLines: [
      "Pending trade intent {{intentPublicId}} on \"{{topicTitle}}\" was closed ({{topicClosedReason}}).",
      "Topic link: {{topicUrl}}",
    ],
    actionLabel: "View topic",
    actionUrlKey: "topicUrl",
  },
});

defineTemplate({
  templateId: "trade.progress_updated",
  category: "trade_updates",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "actorPartyDisplayName", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 有新的进度记录",
    heading: "交易对手方提交了新的进度记录",
    bodyLines: [
      "交易 {{transactionPublicId}} 的参与主体「{{actorPartyDisplayName}}」新增了一条进度记录。",
      "注意：该进度记录为参与方自主填写的自述信息，不代表平台核验；请登录受控交易工作台查看：",
      "{{transactionUrl}}",
    ],
    actionLabel: "登录查看交易进度",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "New status note on transaction {{transactionPublicId}}",
    heading: "Transaction status note posted",
    bodyLines: [
      "{{actorPartyDisplayName}} added a new participant-submitted status note to transaction {{transactionPublicId}}.",
      "Sign in to view details securely: {{transactionUrl}}",
    ],
    actionLabel: "Open transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.contact_disclosed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "discloserPartyDisplayName", "channelTypeLabel", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 对手方已授权披露联系方式",
    heading: "收到单笔交易联系方式授权",
    bodyLines: [
      "「{{discloserPartyDisplayName}}」已在交易 {{transactionPublicId}} 中向您授权披露一项「{{channelTypeLabel}}」联系方式。",
      "为保护双方隐私，邮件正文中绝不展示联系方式明文。请仅在交易工作台登录后查看：",
      "{{transactionUrl}}",
    ],
    actionLabel: "登录后查看联系方式",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Contact channel shared for transaction {{transactionPublicId}}",
    heading: "Transaction contact disclosed",
    bodyLines: [
      "{{discloserPartyDisplayName}} disclosed a {{channelTypeLabel}} contact channel within transaction {{transactionPublicId}}.",
      "For your privacy, contact values are never included in emails. Sign in to view:",
      "{{transactionUrl}}",
    ],
    actionLabel: "Sign in to view contact",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.completion_claimed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "claimantPartyDisplayName", "confirmDeadlineFormatted", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 收到完成确认声明，请及时处理",
    heading: "对方发起了完成确认声明",
    bodyLines: [
      "交易 {{transactionPublicId}} 中，参与方「{{claimantPartyDisplayName}}」已发起完成确认声明。",
      "请于 {{confirmDeadlineFormatted}} 前登录交易工作台确认完成或说明原因退回继续交易（超时将自动退回 InProgress，绝不会推定成交）：",
      "{{transactionUrl}}",
    ],
    actionLabel: "处理完成声明",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Completion claim submitted for transaction {{transactionPublicId}}",
    heading: "Completion confirmation requested",
    bodyLines: [
      "{{claimantPartyDisplayName}} claimed completion for transaction {{transactionPublicId}}.",
      "Confirm or return to InProgress before {{confirmDeadlineFormatted}} (no auto-completion on timeout):",
      "{{transactionUrl}}",
    ],
    actionLabel: "Respond to claim",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.completion_claim_withdrawn",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "claimantPartyDisplayName", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 的完成声明已撤回",
    heading: "完成确认声明被撤回",
    bodyLines: [
      "「{{claimantPartyDisplayName}}」已撤回交易 {{transactionPublicId}} 的完成声明，交易已返回 InProgress 状态。",
      "查看交易：{{transactionUrl}}",
    ],
    actionLabel: "查看交易",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Completion claim withdrawn for transaction {{transactionPublicId}}",
    heading: "Completion claim withdrawn",
    bodyLines: [
      "{{claimantPartyDisplayName}} withdrew the completion claim for transaction {{transactionPublicId}}. The transaction returned to InProgress.",
      "View transaction: {{transactionUrl}}",
    ],
    actionLabel: "View transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.completion_claim_rejected",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "responderPartyDisplayName", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 完成声明已被对方退回继续交易",
    heading: "完成声明已退回 InProgress",
    bodyLines: [
      "交易 {{transactionPublicId}} 中，「{{responderPartyDisplayName}}」选择退回继续交易，当前状态已恢复为 InProgress。",
      "请前往交易工作台查看对方说明：",
      "{{transactionUrl}}",
    ],
    actionLabel: "查看退回原因",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Completion claim returned to InProgress ({{transactionPublicId}})",
    heading: "Completion claim returned",
    bodyLines: [
      "{{responderPartyDisplayName}} returned transaction {{transactionPublicId}} to InProgress.",
      "View details: {{transactionUrl}}",
    ],
    actionLabel: "View transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.completion_claim_timed_out",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "timedOutAtFormatted", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 完成确认超时，已自动退回进行中",
    heading: "完成确认超时退回 InProgress",
    bodyLines: [
      "交易 {{transactionPublicId}} 的完成确认请求已于 {{timedOutAtFormatted}} 到期未获另一方确认，系统已自动将其退回 InProgress 状态。",
      "查看交易：{{transactionUrl}}",
    ],
    actionLabel: "查看交易",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Completion confirmation timed out ({{transactionPublicId}})",
    heading: "Returned to InProgress on timeout",
    bodyLines: [
      "The completion claim on transaction {{transactionPublicId}} expired at {{timedOutAtFormatted}} and returned to InProgress.",
      "View transaction: {{transactionUrl}}",
    ],
    actionLabel: "View transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.transaction_completed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "completedAtFormatted", "transactionUrl"],
  zhCN: {
    subject: "双方已确认交易 {{transactionPublicId}} 完成",
    heading: "交易记录已进入 Completed",
    bodyLines: [
      "交易 {{transactionPublicId}} 已于 {{completedAtFormatted}} 获得买卖双方明确确认完成。",
      "免责声明：Completed 仅表示参与双方自行确认，平台不核验付款或真实履约，也不提供资金担保。",
      "查看记录：{{transactionUrl}}",
    ],
    actionLabel: "查看交易记录",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Transaction {{transactionPublicId}} marked Completed",
    heading: "Transaction Completed by both parties",
    bodyLines: [
      "Both parties confirmed completion of transaction {{transactionPublicId}} at {{completedAtFormatted}}.",
      "View record: {{transactionUrl}}",
    ],
    actionLabel: "View transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.transaction_cancelled",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "cancelledByRoleLabel", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 已被{{cancelledByRoleLabel}}终止记录",
    heading: "交易记录已由单方终止（Cancelled）",
    bodyLines: [
      "交易 {{transactionPublicId}} 已被「{{cancelledByRoleLabel}}」主动单方面终止。",
      "声明：单方终止平台交易记录不构成线下合同解除或平台裁定。查看详情：",
      "{{transactionUrl}}",
    ],
    actionLabel: "查看终止详情",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Transaction {{transactionPublicId}} cancelled by {{cancelledByRoleLabel}}",
    heading: "Transaction Cancelled",
    bodyLines: [
      "Transaction {{transactionPublicId}} was unilaterally cancelled by {{cancelledByRoleLabel}}.",
      "View details: {{transactionUrl}}",
    ],
    actionLabel: "View transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.transaction_expired",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "expiredAtFormatted", "transactionUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 因长期无活动已自动过期",
    heading: "交易记录生命周期自动过期（Expired）",
    bodyLines: [
      "交易 {{transactionPublicId}} 已于 {{expiredAtFormatted}} 因长期缺乏有效参与方活动而自动进入不可逆 Expired 终态。",
      "Expired 仅表示系统自动归档结束，不代表任何履约或付款失败。查看历史记录：",
      "{{transactionUrl}}",
    ],
    actionLabel: "查看历史记录",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "Transaction {{transactionPublicId}} expired due to inactivity",
    heading: "Transaction Expired",
    bodyLines: [
      "Transaction {{transactionPublicId}} transitioned to Expired at {{expiredAtFormatted}} due to inactivity.",
      "View archive: {{transactionUrl}}",
    ],
    actionLabel: "View record",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.topic_disputed_warning",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "transactionPublicId", "topicUrl", "transactionUrl"],
  zhCN: {
    subject: "[风险警示] 交易 {{transactionPublicId}} 关联主题已进入争议冻结",
    heading: "关联交易主题争议冻结警示",
    bodyLines: [
      "您的未完结交易 {{transactionPublicId}} 关联的原始主题「{{topicTitle}}」已被治理冻结为 Disputed。",
      "请谨慎评估后续外部沟通与交易推进风险（平台不介入资金担保或合同仲裁）。",
      "主题页面：{{topicUrl}}",
      "交易页面：{{transactionUrl}}",
    ],
    actionLabel: "查看交易警示详情",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "[Risk Warning] Source topic disputed for transaction {{transactionPublicId}}",
    heading: "Topic Disputed Risk Warning",
    bodyLines: [
      "Source topic \"{{topicTitle}}\" linked to your open transaction {{transactionPublicId}} has entered Disputed status.",
      "Please exercise caution. Topic: {{topicUrl}} | Transaction: {{transactionUrl}}",
    ],
    actionLabel: "View transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.merchant_suspended_warning",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["merchantDisplayName", "transactionPublicId", "transactionUrl"],
  zhCN: {
    subject: "[风险警示] 交易 {{transactionPublicId}} 对手方商家「{{merchantDisplayName}}」已被暂停",
    heading: "对手方商家资格暂停风险警示",
    bodyLines: [
      "与您进行中交易 {{transactionPublicId}} 关联的商家「{{merchantDisplayName}}」已被平台置为暂停状态（Suspended）。",
      "该商家的交易操作权已冻结，您仍可随时查看历史记录或主动终止该笔交易记录：",
      "{{transactionUrl}}",
    ],
    actionLabel: "查看与处置交易",
    actionUrlKey: "transactionUrl",
  },
  en: {
    subject: "[Risk Warning] Counterparty merchant {{merchantDisplayName}} suspended ({{transactionPublicId}})",
    heading: "Counterparty Merchant Suspended",
    bodyLines: [
      "Merchant {{merchantDisplayName}} on transaction {{transactionPublicId}} has been suspended.",
      "You may review records or cancel the transaction at any time: {{transactionUrl}}",
    ],
    actionLabel: "Manage transaction",
    actionUrlKey: "transactionUrl",
  },
});

defineTemplate({
  templateId: "trade.review_invited",
  category: "trade_updates",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "reviewDeadlineFormatted", "reviewUrl"],
  zhCN: {
    subject: "邀请您为已完成的交易 {{transactionPublicId}} 发表评价",
    heading: "双盲交易评价邀请",
    bodyLines: [
      "交易 {{transactionPublicId}} 已确认完成，您可在 {{reviewDeadlineFormatted}} 前提交一次客观评价。",
      "评价采用双盲机制，双方提交后同时公开或于评价窗口期结束公开；评价仅代表个人体验，不代表平台核验。",
      "立即评价：{{reviewUrl}}",
    ],
    actionLabel: "前往评价",
    actionUrlKey: "reviewUrl",
  },
  en: {
    subject: "Leave a review for completed transaction {{transactionPublicId}}",
    heading: "Double-blind trade review invitation",
    bodyLines: [
      "Submit your review for transaction {{transactionPublicId}} before {{reviewDeadlineFormatted}}.",
      "Review link: {{reviewUrl}}",
    ],
    actionLabel: "Submit review",
    actionUrlKey: "reviewUrl",
  },
});

defineTemplate({
  templateId: "trade.review_or_reply_received",
  category: "trade_updates",
  deliveryPath: "outbox_b",
  requiredVars: ["transactionPublicId", "reviewUrl"],
  zhCN: {
    subject: "交易 {{transactionPublicId}} 有新的公开评价或回复",
    heading: "收到交易评价动态",
    bodyLines: [
      "交易 {{transactionPublicId}} 的评价已公开或收到对方追加回复。",
      "查看评价详情：{{reviewUrl}}",
    ],
    actionLabel: "查看评价详情",
    actionUrlKey: "reviewUrl",
  },
  en: {
    subject: "New review or reply on transaction {{transactionPublicId}}",
    heading: "Trade review updated",
    bodyLines: [
      "A review or reply is now visible for transaction {{transactionPublicId}}.",
      "View details: {{reviewUrl}}",
    ],
    actionLabel: "View review",
    actionUrlKey: "reviewUrl",
  },
});

// =====================================================================
// 3.4 举报与社区治理类（#45–#49，严禁泄露内部 resolution_note 与他人隐私）
// =====================================================================
defineTemplate({
  templateId: "moderation.report_submitted",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["reportPublicId", "targetSummary", "myReportsUrl"],
  zhCN: {
    subject: "您的举报已受理（{{reportPublicId}}）",
    heading: "举报提交确认",
    bodyLines: [
      "我们已收到您针对「{{targetSummary}}」的举报（编号 {{reportPublicId}}）。",
      "可随时在我的举报页查看公开处理状态：{{myReportsUrl}}",
    ],
    actionLabel: "查看我的举报",
    actionUrlKey: "myReportsUrl",
  },
  en: {
    subject: "Report submitted ({{reportPublicId}})",
    heading: "Report received",
    bodyLines: [
      "Your report {{reportPublicId}} regarding {{targetSummary}} has been received.",
      "Track status: {{myReportsUrl}}",
    ],
    actionLabel: "View my reports",
    actionUrlKey: "myReportsUrl",
  },
});

defineTemplate({
  templateId: "moderation.report_needs_info",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["reportPublicId", "requestPrompt", "myReportsUrl"],
  zhCN: {
    subject: "举报 {{reportPublicId}} 需要补充说明信息",
    heading: "请补充举报说明",
    bodyLines: [
      "关于举报 {{reportPublicId}}，审核人员需要补充说明：",
      "{{requestPrompt}}",
      "查看与回复入口：{{myReportsUrl}}",
    ],
    actionLabel: "查看举报进展",
    actionUrlKey: "myReportsUrl",
  },
  en: {
    subject: "Additional details requested for report {{reportPublicId}}",
    heading: "More details needed",
    bodyLines: [
      "Regarding report {{reportPublicId}}: {{requestPrompt}}",
      "View report: {{myReportsUrl}}",
    ],
    actionLabel: "View report",
    actionUrlKey: "myReportsUrl",
  },
});

defineTemplate({
  templateId: "moderation.report_status_updated",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["reportPublicId", "visibleStatus", "myReportsUrl"],
  zhCN: {
    subject: "举报 {{reportPublicId}} 状态更新：{{visibleStatus}}",
    heading: "举报处理状态已更新",
    bodyLines: [
      "您的举报 {{reportPublicId}} 当前公开处理状态已更新为：{{visibleStatus}}。",
      "查看详情：{{myReportsUrl}}",
    ],
    actionLabel: "查看我的举报",
    actionUrlKey: "myReportsUrl",
  },
  en: {
    subject: "Report {{reportPublicId}} status updated: {{visibleStatus}}",
    heading: "Report status update",
    bodyLines: [
      "Report {{reportPublicId}} status is now: {{visibleStatus}}.",
      "View details: {{myReportsUrl}}",
    ],
    actionLabel: "View report",
    actionUrlKey: "myReportsUrl",
  },
});

defineTemplate({
  templateId: "moderation.report_resolved",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["reportPublicId", "outcomeSummary", "resolvedAtFormatted", "myReportsUrl"],
  zhCN: {
    subject: "举报 {{reportPublicId}} 已处理完成",
    heading: "举报处理结果通知",
    bodyLines: [
      "您的举报 {{reportPublicId}} 已于 {{resolvedAtFormatted}} 处理完成。",
      "公开处置结论摘要：{{outcomeSummary}}",
      "平台治理不构成现实合同裁判，查看详情：{{myReportsUrl}}",
    ],
    actionLabel: "查看处理详情",
    actionUrlKey: "myReportsUrl",
  },
  en: {
    subject: "Report {{reportPublicId}} resolved",
    heading: "Report resolved",
    bodyLines: [
      "Report {{reportPublicId}} was resolved at {{resolvedAtFormatted}}.",
      "Outcome summary: {{outcomeSummary}}",
      "View details: {{myReportsUrl}}",
    ],
    actionLabel: "View details",
    actionUrlKey: "myReportsUrl",
  },
});

defineTemplate({
  templateId: "moderation.governance_action_notice",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["targetTypeLabel", "actionSummary", "reasonSummary", "appealOrSupportUrl"],
  zhCN: {
    subject: "[治理通知] 您的{{targetTypeLabel}}涉及平台治理措施",
    heading: "平台社区治理通知",
    bodyLines: [
      "处置对象：{{targetTypeLabel}}",
      "治理措施：{{actionSummary}}",
      "依据说明：{{reasonSummary}}",
      "了解申诉或帮助入口：{{appealOrSupportUrl}}",
    ],
    actionLabel: "查看说明与帮助",
    actionUrlKey: "appealOrSupportUrl",
  },
  en: {
    subject: "[Moderation Notice] Governance action on your {{targetTypeLabel}}",
    heading: "Platform moderation notice",
    bodyLines: [
      "Target: {{targetTypeLabel}} | Action: {{actionSummary}}",
      "Reason summary: {{reasonSummary}}",
      "Support entry: {{appealOrSupportUrl}}",
    ],
    actionLabel: "Support entry",
    actionUrlKey: "appealOrSupportUrl",
  },
});

// =====================================================================
// 3.5 法律政策与隐私请求类（#50–#59）
// =====================================================================
defineTemplate({
  templateId: "legal.policy_major_update",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["documentTitle", "version", "effectiveAtFormatted", "revisionSummary", "documentUrl"],
  zhCN: {
    subject: "重大法律政策更新通知：《{{documentTitle}}》（{{version}}）",
    heading: "重要政策修订通知",
    bodyLines: [
      "《{{documentTitle}}》已发布重大修订版本 {{version}}，生效时间：{{effectiveAtFormatted}}。",
      "变更摘要：{{revisionSummary}}",
      "阅读完整文档：{{documentUrl}}",
    ],
    actionLabel: "阅读政策全文",
    actionUrlKey: "documentUrl",
  },
  en: {
    subject: "Major policy update: {{documentTitle}} ({{version}})",
    heading: "Important policy update",
    bodyLines: [
      "{{documentTitle}} version {{version}} becomes effective at {{effectiveAtFormatted}}.",
      "Summary: {{revisionSummary}}",
      "Read document: {{documentUrl}}",
    ],
    actionLabel: "Read policy",
    actionUrlKey: "documentUrl",
  },
});

defineTemplate({
  templateId: "legal.policy_reacceptance_required",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["documentTitle", "version", "reacceptUrl"],
  zhCN: {
    subject: "请确认已更新的《{{documentTitle}}》（{{version}}）以继续使用服务",
    heading: "需要重新确认法律条款",
    bodyLines: [
      "由于《{{documentTitle}}》（{{version}}）属于重大修订版本，请登录后审阅并确认接受以恢复完整发帖与交易权限：",
      "{{reacceptUrl}}",
      "未确认前您仍可继续公开浏览、退订可选邮件、发起隐私请求或注销账户。",
    ],
    actionLabel: "前往审阅并确认",
    actionUrlKey: "reacceptUrl",
  },
  en: {
    subject: "Action required: review updated {{documentTitle}} ({{version}})",
    heading: "Policy re-acceptance required",
    bodyLines: [
      "Please review and accept updated {{documentTitle}} ({{version}}) to continue posting or trading:",
      "{{reacceptUrl}}",
    ],
    actionLabel: "Review and accept",
    actionUrlKey: "reacceptUrl",
  },
});

defineTemplate({
  templateId: "privacy.request_submitted",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "requestTypeLabel", "submittedAtFormatted", "privacyCenterUrl"],
  zhCN: {
    subject: "隐私请求已受理（{{requestPublicId}}）",
    heading: "隐私请求已提交",
    bodyLines: [
      "您于 {{submittedAtFormatted}} 提交的「{{requestTypeLabel}}」请求（编号 {{requestPublicId}}）已受理。",
      "查看状态：{{privacyCenterUrl}}",
    ],
    actionLabel: "进入隐私中心",
    actionUrlKey: "privacyCenterUrl",
  },
  en: {
    subject: "Privacy request submitted ({{requestPublicId}})",
    heading: "Privacy request received",
    bodyLines: [
      "Your {{requestTypeLabel}} request ({{requestPublicId}}) submitted at {{submittedAtFormatted}} was received.",
      "Track status: {{privacyCenterUrl}}",
    ],
    actionLabel: "Privacy center",
    actionUrlKey: "privacyCenterUrl",
  },
});

defineTemplate({
  templateId: "privacy.verification_required",
  category: "mandatory",
  deliveryPath: "direct_a",
  requiredVars: ["requestPublicId", "verifyActionUrl", "expiresAtFormatted"],
  zhCN: {
    subject: "请完成隐私请求的身份核验（{{requestPublicId}}）",
    heading: "隐私请求安全身份验证",
    bodyLines: [
      "为保护您的个人信息安全，处理请求 {{requestPublicId}} 前需要您完成身份确认。",
      "请于 {{expiresAtFormatted}} 前访问以下一次性验证链接：",
      "{{verifyActionUrl}}",
    ],
    actionLabel: "确认隐私请求",
    actionUrlKey: "verifyActionUrl",
  },
  en: {
    subject: "Verify your privacy request ({{requestPublicId}})",
    heading: "Privacy request verification",
    bodyLines: [
      "Please verify privacy request {{requestPublicId}} before {{expiresAtFormatted}}:",
      "{{verifyActionUrl}}",
    ],
    actionLabel: "Verify request",
    actionUrlKey: "verifyActionUrl",
  },
});

defineTemplate({
  templateId: "privacy.request_status_updated",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "statusLabel", "updatedAtFormatted", "privacyCenterUrl"],
  zhCN: {
    subject: "隐私请求 {{requestPublicId}} 状态更新：{{statusLabel}}",
    heading: "隐私请求处理进度更新",
    bodyLines: [
      "隐私请求 {{requestPublicId}} 的处理状态已于 {{updatedAtFormatted}} 更新为：{{statusLabel}}。",
      "查看详情：{{privacyCenterUrl}}",
    ],
    actionLabel: "查看进度",
    actionUrlKey: "privacyCenterUrl",
  },
  en: {
    subject: "Privacy request {{requestPublicId}} status updated: {{statusLabel}}",
    heading: "Privacy request status update",
    bodyLines: [
      "Privacy request {{requestPublicId}} updated to {{statusLabel}} at {{updatedAtFormatted}}.",
      "Details: {{privacyCenterUrl}}",
    ],
    actionLabel: "View status",
    actionUrlKey: "privacyCenterUrl",
  },
});

defineTemplate({
  templateId: "privacy.export_ready",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "exportDownloadUrl", "linkExpiresAtFormatted"],
  zhCN: {
    subject: "您申请的个人数据导出包已准备就绪（{{requestPublicId}}）",
    heading: "个人数据导出包下载通知",
    bodyLines: [
      "编号 {{requestPublicId}} 的个人数据脱敏导出包已生成完成。",
      "请于 {{linkExpiresAtFormatted}} 前登录受保护渠道下载：",
      "{{exportDownloadUrl}}",
    ],
    actionLabel: "下载导出包",
    actionUrlKey: "exportDownloadUrl",
  },
  en: {
    subject: "Your data export is ready ({{requestPublicId}})",
    heading: "Personal data export ready",
    bodyLines: [
      "Your data export for request {{requestPublicId}} is ready until {{linkExpiresAtFormatted}}:",
      "{{exportDownloadUrl}}",
    ],
    actionLabel: "Download export",
    actionUrlKey: "exportDownloadUrl",
  },
});

defineTemplate({
  templateId: "privacy.export_expiring",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "exportDownloadUrl", "linkExpiresAtFormatted"],
  zhCN: {
    subject: "提醒：个人数据导出链接即将过期（{{requestPublicId}}）",
    heading: "导出文件即将过期提醒",
    bodyLines: [
      "隐私请求 {{requestPublicId}} 对应的导出文件下载通道将于 {{linkExpiresAtFormatted}} 到期自动销毁。",
      "下载入口：{{exportDownloadUrl}}",
    ],
    actionLabel: "立即前往下载",
    actionUrlKey: "exportDownloadUrl",
  },
  en: {
    subject: "Reminder: data export expiring soon ({{requestPublicId}})",
    heading: "Data export link expiring",
    bodyLines: [
      "The download link for request {{requestPublicId}} will expire at {{linkExpiresAtFormatted}}:",
      "{{exportDownloadUrl}}",
    ],
    actionLabel: "Download now",
    actionUrlKey: "exportDownloadUrl",
  },
});

defineTemplate({
  templateId: "privacy.request_completed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "outcomeSummary", "completedAtFormatted"],
  zhCN: {
    subject: "隐私请求 {{requestPublicId}} 已处理完成",
    heading: "隐私请求完结通知",
    bodyLines: [
      "您的隐私请求 {{requestPublicId}} 已于 {{completedAtFormatted}} 处理完成。",
      "处理与法定保留说明摘要：{{outcomeSummary}}",
    ],
  },
  en: {
    subject: "Privacy request {{requestPublicId}} completed",
    heading: "Privacy request completed",
    bodyLines: [
      "Your privacy request {{requestPublicId}} was completed at {{completedAtFormatted}}.",
      "Outcome summary: {{outcomeSummary}}",
    ],
  },
});

defineTemplate({
  templateId: "privacy.request_rejected",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "reasonSummary", "appealOrContactUrl"],
  zhCN: {
    subject: "隐私请求 {{requestPublicId}} 未获批准或部分拒绝",
    heading: "隐私请求决定说明",
    bodyLines: [
      "关于您的隐私请求 {{requestPublicId}}，经审核未能完全批准。",
      "原因与法定依据说明：{{reasonSummary}}",
      "复议或咨询入口：{{appealOrContactUrl}}",
    ],
    actionLabel: "查看隐私合规说明",
    actionUrlKey: "appealOrContactUrl",
  },
  en: {
    subject: "Update on privacy request {{requestPublicId}}",
    heading: "Privacy request decision",
    bodyLines: [
      "Privacy request {{requestPublicId}} could not be fulfilled in full.",
      "Reason summary: {{reasonSummary}}",
      "Contact / appeal entry: {{appealOrContactUrl}}",
    ],
    actionLabel: "View details",
    actionUrlKey: "appealOrContactUrl",
  },
});

defineTemplate({
  templateId: "privacy.account_deletion_completed",
  category: "mandatory",
  deliveryPath: "outbox_b",
  requiredVars: ["requestPublicId", "completedAtFormatted", "retentionNoticeSummary"],
  zhCN: {
    subject: "您的账户删除请求已执行完成（{{requestPublicId}}）",
    heading: "账户删除完成确认",
    bodyLines: [
      "编号 {{requestPublicId}} 的账户删除隐私请求已于 {{completedAtFormatted}} 执行完成。",
      "法定审计与留存说明：{{retentionNoticeSummary}}",
    ],
  },
  en: {
    subject: "Account deletion completed ({{requestPublicId}})",
    heading: "Account deletion completed",
    bodyLines: [
      "Privacy deletion request {{requestPublicId}} completed at {{completedAtFormatted}}.",
      "Retention notice: {{retentionNoticeSummary}}",
    ],
  },
});

// =====================================================================
// 3.6 社区活动通知类（#60–#63，均属 community_activity 可退订 + RFC 8058）
// =====================================================================
defineTemplate({
  templateId: "community.mention",
  category: "community_activity",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "floor", "actorUsername", "topicFloorUrl"],
  zhCN: {
    subject: "@{{actorUsername}} 在「{{topicTitle}}」第 #{{floor}} 楼提到了您",
    heading: "您在讨论中被 @提及",
    bodyLines: [
      "@{{actorUsername}} 在帖子「{{topicTitle}}」第 #{{floor}} 楼中提到了您。",
      "直达该楼层查看上下文：{{topicFloorUrl}}",
    ],
    actionLabel: "查看讨论楼层",
    actionUrlKey: "topicFloorUrl",
  },
  en: {
    subject: "@{{actorUsername}} mentioned you in \"{{topicTitle}}\" (#{{floor}})",
    heading: "You were mentioned in a discussion",
    bodyLines: [
      "@{{actorUsername}} mentioned you at floor #{{floor}} of \"{{topicTitle}}\".",
      "Open post: {{topicFloorUrl}}",
    ],
    actionLabel: "View post",
    actionUrlKey: "topicFloorUrl",
  },
});

defineTemplate({
  templateId: "community.topic_reply",
  category: "community_activity",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "floor", "actorUsername", "topicFloorUrl"],
  zhCN: {
    subject: "「{{topicTitle}}」收到 @{{actorUsername}} 的新回复（#{{floor}}）",
    heading: "您的帖子收到新回复",
    bodyLines: [
      "@{{actorUsername}} 回复了您发布的帖子「{{topicTitle}}」（第 #{{floor}} 楼）。",
      "前往查看：{{topicFloorUrl}}",
    ],
    actionLabel: "查看新回复",
    actionUrlKey: "topicFloorUrl",
  },
  en: {
    subject: "New reply from @{{actorUsername}} on \"{{topicTitle}}\" (#{{floor}})",
    heading: "New reply on your topic",
    bodyLines: [
      "@{{actorUsername}} replied to your topic \"{{topicTitle}}\" at floor #{{floor}}.",
      "Open reply: {{topicFloorUrl}}",
    ],
    actionLabel: "View reply",
    actionUrlKey: "topicFloorUrl",
  },
});

defineTemplate({
  templateId: "community.watch_reply",
  category: "community_activity",
  deliveryPath: "outbox_b",
  requiredVars: ["topicTitle", "floor", "actorUsername", "topicFloorUrl"],
  zhCN: {
    subject: "关注的帖子「{{topicTitle}}」有新回复（#{{floor}}）",
    heading: "您关注的帖子有新动态",
    bodyLines: [
      "@{{actorUsername}} 在您关注的帖子「{{topicTitle}}」发布了第 #{{floor}} 楼回复。",
      "查看详情：{{topicFloorUrl}}",
    ],
    actionLabel: "查看帖子更新",
    actionUrlKey: "topicFloorUrl",
  },
  en: {
    subject: "New reply on watched topic \"{{topicTitle}}\" (#{{floor}})",
    heading: "Update on watched topic",
    bodyLines: [
      "@{{actorUsername}} posted floor #{{floor}} in watched topic \"{{topicTitle}}\".",
      "View topic: {{topicFloorUrl}}",
    ],
    actionLabel: "View update",
    actionUrlKey: "topicFloorUrl",
  },
});

defineTemplate({
  templateId: "community.upvote_aggregate",
  category: "community_activity",
  deliveryPath: "outbox_b",
  requiredVars: ["targetSummary", "aggregateCount", "targetUrl"],
  zhCN: {
    subject: "您的内容近期获得了 {{aggregateCount}} 次新点赞",
    heading: "社区点赞聚合通知",
    bodyLines: [
      "您发布的「{{targetSummary}}」共收到了 {{aggregateCount}} 次新的点赞。",
      "查看对应内容：{{targetUrl}}",
    ],
    actionLabel: "查看内容",
    actionUrlKey: "targetUrl",
  },
  en: {
    subject: "Your post received {{aggregateCount}} new upvotes",
    heading: "Upvote summary",
    bodyLines: [
      "Your post \"{{targetSummary}}\" received {{aggregateCount}} upvotes.",
      "View post: {{targetUrl}}",
    ],
    actionLabel: "View post",
    actionUrlKey: "targetUrl",
  },
});

export function getEmailTemplateDefinition(
  templateId: EmailTemplateId
): EmailTemplateDefinition {
  const def = TEMPLATE_BY_ID.get(templateId);
  if (!def) {
    throw new Error(`Unknown email template ID: ${templateId}`);
  }
  return def;
}

export function getAllEmailTemplateDefinitions(): EmailTemplateDefinition[] {
  return EMAIL_TEMPLATE_IDS.map((id) => getEmailTemplateDefinition(id));
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeHref(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) {
    return trimmed.replace(/[\r\n\0]/g, "");
  }
  return "#";
}

function interpolate(
  pattern: string,
  variables: EmailTemplateVariables,
  escapeValues: boolean
): string {
  return pattern.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key: string) => {
    const val = variables[key];
    if (val === undefined || val === null) {
      return "";
    }
    const str = String(val);
    return escapeValues ? escapeHtml(str) : str;
  });
}

function isCompleteLocalizedSpec(
  spec: Partial<LocalizedEmailTemplateSpec> | undefined
): spec is LocalizedEmailTemplateSpec {
  if (!spec) return false;
  if (!spec.subject?.trim() || !spec.heading?.trim()) return false;
  if (!Array.isArray(spec.bodyLines) || spec.bodyLines.length === 0) return false;
  if (spec.bodyLines.some((line) => typeof line !== "string" || !line.trim())) return false;
  if (spec.actionUrlKey && !spec.actionLabel?.trim()) return false;
  return true;
}

export interface RenderEmailTemplateInput {
  templateId: EmailTemplateId;
  locale?: string | null;
  timeZone?: string | null;
  appUrl?: string;
  unsubscribeUrl?: string | null;
  brandLogoUrl?: string | null;
  siteName?: string | null;
  siteTagline?: string | null;
  variables: EmailTemplateVariables;
  overrideDefinition?: EmailTemplateDefinition;
}

export interface RenderedEmailContent {
  templateId: EmailTemplateId;
  category: EmailCategory;
  deliveryPath: EmailDeliveryPath;
  effectiveLocale: LanguageCode;
  fallbackUsed: boolean;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}

/**
 * 集中双语邮件模板渲染器（`zh-CN` 为默认及唯一缺失回退）：
 * - 当收件人设为 `en` 但该模板或任一局部段缺失英文定义时，**整封邮件全量回退至 `zh-CN`**（`fallbackUsed: true`）；
 * - 统一输出内联响应式单栏 HTML 与完整纯文本双格式，全部动态插值强制 HTML 实体转义防 XSS；
 * - 仅可选邮件允许附加 RFC 8058 一键退订头，必要邮件绝不混入一键退订头。
 */
export function renderEmailTemplate(
  input: RenderEmailTemplateInput
): RenderedEmailContent {
  const def = input.overrideDefinition ?? getEmailTemplateDefinition(input.templateId);
  for (const key of def.requiredVars) {
    const v = input.variables[key];
    if (v === undefined || v === null || String(v).length === 0) {
      throw new Error(
        `Missing required variable "${key}" for email template "${def.templateId}"`
      );
    }
  }

  const requestedLocale = resolveLocaleOrDefault(input.locale);
  let effectiveLocale: LanguageCode = DEFAULT_LOCALE;
  let fallbackUsed = false;
  let spec = def.zhCN;

  if (requestedLocale === "en") {
    if (isCompleteLocalizedSpec(def.en)) {
      effectiveLocale = "en";
      spec = def.en;
    } else {
      effectiveLocale = "zh-CN";
      fallbackUsed = true;
      spec = def.zhCN;
    }
  }

  const appUrl = (input.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
  const preferencesUrl = `${appUrl}/settings/notifications/email`;
  const termsUrl = `${appUrl}/legal/terms`;
  const privacyUrl = `${appUrl}/legal/privacy`;
  const renderedAt = formatDateTimeInZone(new Date(), {
    locale: effectiveLocale,
    timeZone: input.timeZone,
  });

  const subject = interpolate(spec.subject, input.variables, false).replace(/[\r\n\0]+/g, " ");
  const headingPlain = interpolate(spec.heading, input.variables, false);
  const headingHtml = interpolate(spec.heading, input.variables, true);
  const bodyPlainLines = spec.bodyLines.map((line) =>
    interpolate(line, input.variables, false)
  );
  const bodyHtmlParagraphs = spec.bodyLines.map(
    (line) =>
      `<p style="margin:0 0 14px 0;color:#1f2937;font-size:15px;line-height:1.65;word-break:break-word;">${interpolate(line, input.variables, true)}</p>`
  );

  const actionUrlRaw =
    spec.actionUrlKey && input.variables[spec.actionUrlKey] !== undefined
      ? String(input.variables[spec.actionUrlKey])
      : null;

  const isOptionalCategory = def.category !== "mandatory";
  const unsubscribeUrl =
    isOptionalCategory && input.unsubscribeUrl ? input.unsubscribeUrl : null;

  const resolvedSiteName = input.siteName?.trim() || "HelloPit";
  const resolvedTagline = input.siteTagline?.trim() || `${resolvedSiteName} 技术社区与轻量交易市场`;

  const footerLabels =
    effectiveLocale === "en"
      ? {
          brandSubtitle: `${resolvedSiteName} Technical Community & Lightweight Marketplace`,
          prefs: "Email Notification Preferences",
          terms: "Terms",
          privacy: "Privacy",
          unsubscribe: "Unsubscribe from this category",
          sentAt: `Generated (${input.timeZone || "UTC"}): ${renderedAt}`,
        }
      : {
          brandSubtitle: resolvedTagline,
          prefs: "邮件通知偏好中心",
          terms: "服务条款",
          privacy: "隐私政策",
          unsubscribe: "退订此类邮件",
          sentAt: `发送时间 (${input.timeZone || "UTC"}): ${renderedAt}`,
        };

  const textParts = [
    `[${resolvedSiteName}] ${headingPlain}`,
    ``,
    ...bodyPlainLines,
  ];
  if (actionUrlRaw && spec.actionLabel) {
    textParts.push(``, `${spec.actionLabel}: ${actionUrlRaw}`);
  }
  if (spec.footnote) {
    textParts.push(``, interpolate(spec.footnote, input.variables, false));
  }
  textParts.push(
    ``,
    `---`,
    footerLabels.brandSubtitle,
    `${footerLabels.prefs}: ${preferencesUrl}`,
    ...(unsubscribeUrl ? [`${footerLabels.unsubscribe}: ${unsubscribeUrl}`] : []),
    `${footerLabels.terms}: ${termsUrl} | ${footerLabels.privacy}: ${privacyUrl}`,
    footerLabels.sentAt
  );

  const ctaHtml =
    actionUrlRaw && spec.actionLabel
      ? `<div style="margin:22px 0;"><a href="${escapeHtml(sanitizeHref(actionUrlRaw))}" style="display:inline-block;padding:11px 22px;background-color:#111827;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">${escapeHtml(spec.actionLabel)}</a></div>`
      : "";

  const footnoteHtml = spec.footnote
    ? `<p style="margin:16px 0 0 0;color:#6b7280;font-size:13px;line-height:1.5;">${interpolate(spec.footnote, input.variables, true)}</p>`
    : "";

  const unsubscribeFooterHtml = unsubscribeUrl
    ? ` &middot; <a href="${escapeHtml(sanitizeHref(unsubscribeUrl))}" style="color:#4b5563;text-decoration:underline;">${escapeHtml(footerLabels.unsubscribe)}</a>`
    : "";

  const safeBrandLogoUrl =
    input.brandLogoUrl && /^https?:\/\//i.test(input.brandLogoUrl.trim())
      ? input.brandLogoUrl.trim().replace(/[\r\n\0"<>]/g, "")
      : null;

  const headerBrandHtml = safeBrandLogoUrl
    ? `<img src="${escapeHtml(safeBrandLogoUrl)}" alt="${escapeHtml(resolvedSiteName)}" style="max-height:32px;width:auto;display:block;border:0;" />`
    : escapeHtml(resolvedSiteName);

  const html = [
    `<!DOCTYPE html>`,
    `<html lang="${effectiveLocale}">`,
    `<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${escapeHtml(subject)}</title></head>`,
    `<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f3f4f6;padding:24px 12px;">`,
    `<tr><td align="center">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:8px;border:1px solid #e5e7eb;overflow:hidden;">`,
    `<tr><td style="padding:18px 24px;background-color:#111827;color:#ffffff;font-size:16px;font-weight:700;letter-spacing:0.3px;">${headerBrandHtml}</td></tr>`,
    `<tr><td style="padding:24px;">`,
    `<h1 style="margin:0 0 16px 0;font-size:19px;line-height:1.4;color:#111827;">${headingHtml}</h1>`,
    ...bodyHtmlParagraphs,
    ctaHtml,
    footnoteHtml,
    `</td></tr>`,
    `<tr><td style="padding:16px 24px;background-color:#f9fafb;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;line-height:1.6;">`,
    `<div style="margin-bottom:6px;font-weight:600;color:#4b5563;">${escapeHtml(footerLabels.brandSubtitle)}</div>`,
    `<div><a href="${escapeHtml(sanitizeHref(preferencesUrl))}" style="color:#4b5563;text-decoration:underline;">${escapeHtml(footerLabels.prefs)}</a>${unsubscribeFooterHtml} &middot; <a href="${escapeHtml(sanitizeHref(termsUrl))}" style="color:#4b5563;text-decoration:underline;">${escapeHtml(footerLabels.terms)}</a> &middot; <a href="${escapeHtml(sanitizeHref(privacyUrl))}" style="color:#4b5563;text-decoration:underline;">${escapeHtml(footerLabels.privacy)}</a></div>`,
    `<div style="margin-top:6px;">${escapeHtml(footerLabels.sentAt)}</div>`,
    `</td></tr>`,
    `</table>`,
    `</td></tr>`,
    `</table>`,
    `</body></html>`,
  ].join("");

  const headers: Record<string, string> | undefined = unsubscribeUrl
    ? {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }
    : undefined;

  return {
    templateId: def.templateId,
    category: def.category,
    deliveryPath: def.deliveryPath,
    effectiveLocale,
    fallbackUsed,
    subject,
    text: textParts.join("\n"),
    html,
    ...(headers ? { headers } : {}),
  };
}
