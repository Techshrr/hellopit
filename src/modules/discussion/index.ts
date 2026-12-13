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
  listTopicReplies,
  resolveFloorPage,
  type PublicReplyItem,
  type ReplyPageResult,
} from "./reply-service";
export { getDiscussionDeps } from "./runtime";
export {
  createTopic,
  getPublicTopicByPublicId,
  listActiveTopicsForSitemap,
  listPublicTopicsByIds,
  listTopics,
  type CreateTopicInput,
  type DiscussionDeps,
  type TopicDetail,
  type TopicListItem,
  type TopicSortMode,
} from "./service";
