export const DISCUSSION_MODULE = "discussion" as const;

export { DiscussionError } from "./errors";
export {
  renderSafeMarkdown,
  validateSafeUrl,
  type RenderedMarkdown,
  type SafeMarkdownOptions,
} from "./markdown";
export { getDiscussionDeps } from "./runtime";
export {
  createTopic,
  getPublicTopicByPublicId,
  listActiveTopicsForSitemap,
  listTopics,
  type CreateTopicInput,
  type DiscussionDeps,
  type TopicDetail,
  type TopicListItem,
  type TopicSortMode,
} from "./service";
