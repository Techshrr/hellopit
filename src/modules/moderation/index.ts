export const MODERATION_MODULE = "moderation" as const;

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
  listReports,
  moderateMoveTopicNode,
  moderateMuteAccount,
  moderateTopicFlag,
  resolveReport,
  type PublicModerationLogItem,
  type PublicReportItem,
  type TopicFlagModerationAction,
} from "./service";
