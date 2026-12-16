/**
 * 全站统一简体中文 UI 状态与枚举显示字典。
 * 保持后端协议/数据库枚举值不变，仅对外渲染规范、自然的简体中文文案。
 */

export function formatTradeKind(kind: string): string {
  switch (kind) {
    case "sell":
      return "出售";
    case "buy":
      return "求购";
    case "service":
      return "服务";
    case "deal":
      return "优惠情报";
    default:
      return kind;
  }
}

export function formatTradeTopicStatus(status: string): string {
  switch (status) {
    case "Active":
      return "进行中";
    case "Completed":
      return "已成交";
    case "Closed":
      return "已关闭";
    case "Expired":
      return "已过期";
    case "Disputed":
      return "争议冻结";
    default:
      return status;
  }
}

export function formatTradeIntentStatus(status: string): string {
  switch (status) {
    case "Pending":
      return "待处理";
    case "Accepted":
      return "已接受";
    case "Declined":
      return "已拒绝";
    case "Withdrawn":
      return "已撤回";
    case "Expired":
      return "已过期";
    case "ClosedByTopic":
      return "因帖子关闭而失效";
    default:
      return status;
  }
}

export function formatTransactionStatus(status: string): string {
  switch (status) {
    case "InProgress":
      return "进行中";
    case "CompletionPending":
      return "待确认完成";
    case "Completed":
      return "双方已确认完成";
    case "Cancelled":
      return "已终止记录";
    case "Expired":
      return "记录已过期";
    default:
      return status;
  }
}

export function formatMerchantType(type: string): string {
  switch (type) {
    case "individual":
      return "个人商家";
    case "business":
      return "企业商家";
    default:
      return type;
  }
}

export function formatMerchantOperatingStatus(status: string): string {
  switch (status) {
    case "verified":
    case "Verified":
      return "已认证";
    case "unverified":
    case "Unverified":
      return "待认证";
    case "expired":
    case "Expired":
      return "认证已过期";
    case "withdrawn":
    case "Withdrawn":
      return "已主动退出";
    case "suspended":
    case "Suspended":
      return "已暂停";
    default:
      return status;
  }
}

export function formatMerchantApplicationStatus(status: string): string {
  switch (status) {
    case "Draft":
    case "draft":
      return "草稿";
    case "Submitted":
    case "submitted":
      return "已提交待审";
    case "UnderReview":
    case "under_review":
      return "审核中";
    case "NeedsInformation":
    case "needs_information":
      return "待补充材料";
    case "Verified":
    case "approved":
      return "已通过认证";
    case "Rejected":
    case "rejected":
      return "已驳回";
    default:
      return status;
  }
}

export function formatMerchantRole(role: string): string {
  switch (role) {
    case "owner":
      return "所有者";
    case "trade_manager":
      return "交易管理员";
    case "editor":
      return "资料编辑员";
    default:
      return role;
  }
}

export function formatAccountRole(role: string): string {
  switch (role) {
    case "admin":
      return "管理员";
    case "moderator":
      return "版主";
    case "member":
      return "会员";
    default:
      return role;
  }
}

export function formatUpdateRunStatus(status: string): string {
  switch (status) {
    case "queued":
      return "排队中";
    case "backing_up":
      return "数据库备份中";
    case "downloading":
      return "下载更新包";
    case "verifying":
      return "校验签名与哈希";
    case "maintenance":
      return "维护模式中";
    case "switching":
      return "切换镜像中";
    case "migrating":
      return "执行数据库迁移";
    case "health_checking":
      return "健康检查中";
    case "succeeded":
      return "升级成功";
    case "rolling_back":
      return "自动回滚中";
    case "rolled_back":
      return "已自动回滚";
    case "failed":
      return "失败中止";
    default:
      return status;
  }
}

export function formatReportStatus(status: string): string {
  switch (status) {
    case "open":
    case "pending":
      return "待处理";
    case "under_review":
    case "investigating":
      return "核查中";
    case "needs_info":
      return "待补充说明";
    case "resolved":
      return "已处理";
    case "dismissed":
      return "已驳回";
    default:
      return status;
  }
}

export function formatPrivacyRequestStatus(status: string): string {
  switch (status) {
    case "pending_verification":
      return "待身份验证";
    case "queued":
    case "submitted":
      return "已受理排队";
    case "in_progress":
    case "processing":
      return "处理中";
    case "completed":
      return "已完成";
    case "rejected":
      return "已拒绝";
    default:
      return status;
  }
}

export function formatReviewSentiment(sentiment: string): string {
  switch (sentiment) {
    case "positive":
      return "好评";
    case "neutral":
      return "中评";
    case "negative":
      return "差评";
    default:
      return sentiment;
  }
}

export function formatDateTimeCn(iso: string | Date): string {
  const str = typeof iso === "string" ? iso : iso.toISOString();
  return str.slice(0, 16).replace("T", " ");
}

export function formatTrustLevelLabel(level: number): string {
  return `信任等级 ${level} 级`;
}

export function formatTrustLevelBadge(level: number): string {
  return `${level} 级`;
}

export function formatInviteCodeStatus(status: string): string {
  switch (status) {
    case "unused":
      return "未使用";
    case "used":
      return "已使用";
    case "revoked":
      return "已作废";
    case "expired":
      return "已过期";
    default:
      return status;
  }
}

export function formatAllowlistAuditAction(action: string): string {
  switch (action) {
    case "bootstrap_add":
      return "初始化导入域名";
    case "add":
      return "新增域名";
    case "enable":
      return "重新启用";
    case "disable":
    case "remove":
      return "移出白名单";
    default:
      return action;
  }
}

export function formatPrivacyRequestType(type: string): string {
  switch (type) {
    case "export":
      return "数据导出";
    case "access":
      return "信息查阅";
    case "deletion":
      return "账号与数据删除";
    case "rectification":
      return "信息更正";
    default:
      return type;
  }
}

export function formatPrivacyDeliveryChannel(channel: string): string {
  switch (channel) {
    case "authenticated_session":
      return "已登录安全会话下载";
    case "manual_compliance":
      return "人工合规交付";
    case "email_verified_link":
      return "白名单邮箱安全下载";
    default:
      return channel;
  }
}

export function formatUpdateChannel(channel: string): string {
  switch (channel) {
    case "stable":
      return "稳定通道";
    case "preview":
      return "预览测试通道";
    default:
      return channel;
  }
}

export function formatUpdateSeverity(severity: string): string {
  switch (severity) {
    case "critical":
      return "紧急安全";
    case "high":
      return "高危修复";
    case "medium":
    case "normal":
      return "常规更新";
    case "low":
      return "低风险维护";
    default:
      return severity;
  }
}

export function formatModerationTargetType(targetType: string): string {
  switch (targetType) {
    case "topic":
      return "帖子";
    case "reply":
      return "回复";
    case "account":
      return "账户";
    case "report":
      return "举报工单";
    case "config":
      return "系统配置";
    case "merchant":
      return "商家主体";
    case "merchant_application":
      return "商家认证申请";
    case "email_allowlist":
      return "邮箱域名白名单";
    case "legal_document":
      return "法律政策文档";
    case "jurisdiction":
      return "地区准入策略";
    case "privacy_request":
      return "隐私请求";
    case "trade_transaction":
      return "交易记录";
    case "trade_review":
      return "交易评价";
    default:
      return targetType;
  }
}

export function formatModerationAction(action: string): string {
  const map: Record<string, string> = {
    topic_pin: "置顶帖子",
    topic_unpin: "取消置顶",
    topic_sink: "沉底帖子",
    topic_unsink: "取消沉底",
    topic_lock: "锁定回复",
    topic_unlock: "解除锁定",
    topic_move: "移动版块",
    topic_hide: "隐藏帖子",
    topic_unhide: "恢复帖子显示",
    reply_hide: "隐藏回复",
    account_mute: "限时禁言",
    account_unmute: "解除禁言",
    account_ban: "永久封禁",
    trust_level_override: "手动调整信任等级",
    trust_level_override_clear: "解除信任等级覆盖",
    moderator_assign: "委任版主",
    moderator_revoke: "撤销版主",
    config_update: "更新系统配置",
    branding_asset_update: "更新网站品牌资产",
    branding_asset_updated: "更新网站品牌资产",
    branding_asset_reset: "重置网站品牌资产",
    site_settings_update: "更新网站基本信息",
    site_settings_reset: "恢复默认网站基本信息",
    email_allowlist_add: "添加白名单域名",
    email_allowlist_remove: "移出白名单域名",
    merchant_application_review: "审核商家认证申请",
    merchant_status_suspended: "暂停商家经营状态",
    merchant_status_verified: "恢复商家认证状态",
    merchant_status_expired: "标记商家认证过期",
    merchant_status_withdrawn: "强制退出商家资格",
    merchant_owner_recovery: "失联商家所有者恢复",
    legal_document_publish: "发布法律政策版本",
    jurisdiction_upsert: "更新地区准入策略",
    privacy_request_process: "处置隐私请求",
    report_resolve: "采纳并结案举报",
    report_dismiss: "驳回举报",
    trade_topic_dispute: "冻结交易帖警示",
    trade_review_hide: "隐藏违规交易评价",
    trade_review_restore: "恢复交易评价展示",
  };
  return map[action] ?? action;
}

export function formatLegalScope(scope: string): string {
  switch (scope) {
    case "registration":
      return "账户注册与基础使用";
    case "merchant_onboarding":
      return "商家入驻与主体认证";
    case "trade_action":
      return "交易发布与履约交互";
    case "informational":
      return "公开规则与说明";
    default:
      return scope;
  }
}

export function formatTradeEventReason(reason: string): string {
  if (!reason) return "";
  if (reason === "INTENT_ACCEPTED") return "交易意向已接受建单";
  if (reason.startsWith("DISCLOSED_")) return "已授权披露联系方式";
  if (reason.startsWith("REVOKED_")) return "已撤回联系方式授权";
  if (reason.startsWith("PROGRESS_ADDED")) return "已追加交易进度备注";
  if (reason === "COMPLETION_CLAIMED" || reason.startsWith("CLAIM_")) return "已发起完成确认声明";
  if (reason === "COMPLETION_CONFIRMED") return "对方已确认交易完成";
  if (reason === "COMPLETION_REJECTED") return "对方已退回继续交易";
  if (reason === "COMPLETION_WITHDRAWN") return "已撤回完成确认声明";
  if (reason === "COMPLETION_TIMEOUT") return "确认超时自动退回进行中";
  if (reason === "INACTIVITY_EXPIRED") return "长期无有效活动自动过期";
  if (reason === "CANCELLED") return "已终止交易记录";
  return reason;
}
