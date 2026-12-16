export const DISCUSSION_MODULE = "discussion" as const;

export { DiscussionError } from "./errors";
export {
  adjustTargetUpvoteCount,
  getAccountContentContributionStats,
  getUpvoteTargetMeta,
  resolveTopicInternalId,
  resolveUpvoteTargetIds,
  type AccountContentContribution,
  type UpvoteTargetMeta,
} from "./engagement-bridge";
export {
  computeTopicHotScore,
  recalculateActiveTopicHotScores,
  type HotScoreInput,
} from "./hot-score";
export {
  createAppend,
  editReply,
  editTopic,
  listAppendsByTargets,
  listOwnDiscussionForPrivacyExport,
  withdrawReply,
  withdrawTopic,
  type PublicAppendItem,
} from "./lifecycle-service";
export {
  enhanceDiscussionRefsHtml,
  renderSafeMarkdown,
  validateSafeUrl,
  type RenderedMarkdown,
  type SafeMarkdownOptions,
} from "./markdown";
export {
  createReply,
  getReplyByFloor,
  listPublicRepliesByAuthor,
  listTopicReplies,
  resolveFloorPage,
  type AuthorPublicReplySummary,
  type PublicReplyItem,
  type ReplyPageResult,
} from "./reply-service";
export { getDiscussionDeps } from "./runtime";
export {
  getReplyModerationMeta,
  getTopicModerationMeta,
  hideReplyForModeration,
  hideTopicForModeration,
  purgeReplyInDatabase,
  purgeTopicInDatabase,
  setTopicModerationFlags,
  type ReplyModerationMeta,
  type TopicModerationMeta,
} from "./moderation-bridge";
export {
  createTopic,
  expireStalePinnedTopics,
  getPublicTopicByPublicId,
  listActiveTopicsForSitemap,
  listPinnedTopics,
  listPublicTopicsByIds,
  listTopics,
  type CreateTopicInput,
  type DiscussionDeps,
  type PinScope,
  type TopicDetail,
  type TopicListItem,
  type TopicSortMode,
} from "./service";
export {
  closeActiveMerchantTradeTopics,
  expireInactiveTradeTopics,
  getTradeDetailForTopic,
  getTradeSummaryMapByTopicIds,
  getTradeTopicMetaForMarketplace,
  lockAndAssertTradeTopicActiveInTx,
  moveTopicNodeSafely,
  TRADE_TOPIC_DISPUTED_EVENT,
  TRADE_TOPIC_LEFT_ACTIVE_EVENT,
  transitionTradeStatusByAuthor,
  transitionTradeStatusByGovernance,
  type MarketplaceTradeTopicMeta,
  type PublicTradeDetail,
  type PublicTradeSummary,
  type TradeStatusHistoryItem,
  type TradeStatusTransitionResult,
} from "./trade-service";
export {
  assertValidTradeTransition,
  CONTACT_VISIBILITIES,
  normalizeTradeInput,
  resolveVisibleTradeContact,
  TRADE_KINDS,
  TRADE_STATUSES,
  type ContactVisibility,
  type CreateTradeInput,
  type TradeKind,
  type TradeStatus,
  type TradeTransitionRole,
  type VisibleTradeContactResult,
} from "./trade-state-machine";
