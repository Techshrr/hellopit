export type SearchDocType = "topic" | "reply";

export interface SearchDocumentInput {
  docType: SearchDocType;
  docPublicId: string;
  topicPublicId: string;
  floor: number | null;
  nodeSlug: string;
  authorUsernameLower: string | null;
  authorDisplayName: string;
  topicType?: string;
  tradeKind?: string | null;
  tradeStatus?: string | null;
  title: string;
  bodyPlain: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SearchQueryInput {
  q: string;
  nodeSlug?: string;
  author?: string;
  docType?: SearchDocType;
  topicType?: string;
  tradeKind?: string;
  tradeStatus?: string;
  page?: number;
  pageSize?: number;
}

export interface SearchHit {
  docType: SearchDocType;
  docPublicId: string;
  topicPublicId: string;
  floor: number | null;
  nodeSlug: string;
  authorUsername: string | null;
  authorDisplayName: string;
  topicType: string;
  tradeKind: string | null;
  tradeStatus: string | null;
  title: string;
  excerpt: string;
  createdAt: string;
}

export interface SearchResultPage {
  items: SearchHit[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

/**
 * 抽象搜索引擎适配器接口，支持从 PostgreSQL 平滑演进至独立搜索引擎。
 */
export interface SearchEngineAdapter {
  upsertDocument(doc: SearchDocumentInput): Promise<void>;
  deleteDocument(docType: SearchDocType, docPublicId: string): Promise<void>;
  deleteByTopicPublicId(topicPublicId: string): Promise<void>;
  search(query: SearchQueryInput): Promise<SearchResultPage>;
}
