export const ENGAGEMENT_MODULE = "engagement" as const;

export { EngagementError } from "./errors";
export {
  CREDIT_POLICY_CONFIG_KEY,
  creditPolicySchema,
  loadCreditPolicy,
  type CreditPolicyConfig,
} from "./policy";
export { getEngagementDeps } from "./runtime";
export {
  getViewerTopicPreferences,
  listBookmarkedTopics,
  listIgnoredTopicIds,
  listIgnoredTopics,
  listTopicWatcherAccountIds,
  toggleBookmark,
  toggleIgnoreTopic,
  toggleWatch,
  type ViewerTopicPreferences,
} from "./preference-service";
export {
  evaluateTrustLevel,
  loadTrustLevelPolicy,
  runTrustLevelEvaluationBatch,
  TRUST_LEVEL_POLICY_CONFIG_KEY,
  trustLevelPolicySchema,
  trustLevelThresholdSchema,
  type TrustEvaluationBatchSummary,
  type TrustLevelMetrics,
  type TrustLevelPolicyConfig,
  type TrustLevelThreshold,
} from "./trust-level";
export {
  getAccountCreditSummary,
  listViewerUpvotedTargets,
  performDailyCheckin,
  toggleUpvote,
  type CheckinResult,
  type CreditLedgerEntryView,
  type CreditSummaryView,
  type EngagementDeps,
  type UpvoteToggleResult,
  type ViewerUpvotedTargets,
} from "./service";
