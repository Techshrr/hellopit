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
      return "原帖已关闭";
    default:
      return status;
  }
}

export function formatTransactionStatus(status: string): string {
  switch (status) {
    case "InProgress":
      return "进行中";
    case "CompletionPending":
      return "待对方确认完成";
    case "Completed":
      return "已完成";
    case "Cancelled":
      return "已取消";
    case "Expired":
      return "已过期";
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
      return "资料编辑";
    default:
      return role;
  }
}

export function formatAccountRole(role: string): string {
  switch (role) {
    case "admin":
      return "超级管理员";
    case "moderator":
      return "版主";
    case "member":
      return "正式会员";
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
