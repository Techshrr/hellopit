export const MODERATION_MODULE = "moderation" as const;

export {
  adminAssignModerator,
  adminBanAccountPermanently,
  adminClearTrustLevelOverride,
  adminCreateInviteCode,
  adminCreateNode,
  adminCreateTab,
  adminGetAccountTrustLevel,
  adminGetEditableConfigs,
  adminGetRegistrationOverview,
  adminListNodeModerators,
  adminListTaxonomy,
  adminRevokeInviteCode,
  adminSetRegistrationMode,
  adminSetTrustLevelOverride,
  adminUpdateNode,
  adminUpdateSystemConfig,
  adminUpdateTab,
  V1_FEATURE_DEFAULTS_CONFIG_KEY,
  type AdminEditableConfigItem,
  type AdminModeratorBindingItem,
  type AllowedAdminConfigKey,
} from "./admin-service";
export {
  legalPurgeContent,
  moderateFreezeTradeDispute,
  moderateHideReply,
  moderateHideTopic,
  moderateResolveTradeDispute,
  type LegalPurgeDeps,
  type LegalPurgeResult,
} from "./enforcement-service";
export { ModerationError } from "./errors";
export {
  assertAdminRole,
  assertCanModerateAccount,
  assertCanModerateNode,
  assertStaffRole,
  getModeratorNodeScopes,
  type ModerationActor,
} from "./permissions";
export { getModerationDb } from "./runtime";
export {
  appendModerationLog,
  assignNodeModerator,
  createReport,
  listModerationLogs,
  listOwnReportsForPrivacyExport,
  listReports,
  moderateMoveTopicNode,
  moderateMuteAccount,
  moderateTopicFlag,
  resolveReport,
  type PublicModerationLogItem,
  type PublicReportItem,
  type TopicFlagModerationAction,
} from "./service";
export {
  createTransactionReport,
  listMyReports,
  moderateApplyTransactionGovernance,
  moderateHideTradeReview,
  TRANSACTION_REPORT_CATEGORIES,
  TRANSACTION_REPORT_CATEGORY_LABELS,
  updateReportProgressForModeration,
  type MyReportItem,
  type TransactionReportCategory,
} from "./transaction-report-service";
