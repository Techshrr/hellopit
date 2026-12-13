export const SEARCH_MODULE = "search" as const;

export type {
  SearchDocType,
  SearchDocumentInput,
  SearchEngineAdapter,
  SearchHit,
  SearchQueryInput,
  SearchResultPage,
} from "./adapter";
export { PostgresSearchAdapter } from "./postgres-adapter";
export { getSearchDeps } from "./runtime";
export {
  removeSearchDocument,
  removeTopicSearchDocuments,
  resolveSearchAdapter,
  searchPublicContent,
  stripMarkdownToPlainText,
  syncReplySearchDocument,
  syncTopicSearchDocument,
  type SearchDeps,
} from "./service";
