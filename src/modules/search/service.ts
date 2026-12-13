import type { Database } from "@/shared/db";
import type {
  SearchDocType,
  SearchDocumentInput,
  SearchEngineAdapter,
  SearchQueryInput,
  SearchResultPage,
} from "./adapter";
import { PostgresSearchAdapter } from "./postgres-adapter";

export interface SearchDeps {
  db: Database;
  tsConfig?: string;
  adapter?: SearchEngineAdapter;
}

export function resolveSearchAdapter(deps: SearchDeps): SearchEngineAdapter {
  return deps.adapter ?? new PostgresSearchAdapter(deps.db, deps.tsConfig ?? "simple");
}

/**
 * 将 Markdown 文本清洗为仅适合全文索引的纯文本（剥离 HTML 标签、Markdown 标记与冗余空白）。
 */
export function stripMarkdownToPlainText(markdown: string): string {
  return markdown
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~>#-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function syncTopicSearchDocument(
  deps: SearchDeps,
  input: {
    topicPublicId: string;
    nodeSlug: string;
    authorUsernameLower: string | null;
    authorDisplayName: string;
    topicType?: string;
    tradeKind?: string | null;
    tradeStatus?: string | null;
    title: string;
    bodyMarkdown: string;
    appendMarkdowns?: string[];
    createdAt?: Date;
    updatedAt?: Date;
  }
): Promise<void> {
  const parts = [stripMarkdownToPlainText(input.bodyMarkdown)];
  for (const appendMd of input.appendMarkdowns ?? []) {
    const cleaned = stripMarkdownToPlainText(appendMd);
    if (cleaned) {
      parts.push(cleaned);
    }
  }

  const doc: SearchDocumentInput = {
    docType: "topic",
    docPublicId: input.topicPublicId,
    topicPublicId: input.topicPublicId,
    floor: null,
    nodeSlug: input.nodeSlug,
    authorUsernameLower: input.authorUsernameLower,
    authorDisplayName: input.authorDisplayName,
    topicType: input.topicType ?? "discussion",
    tradeKind: input.tradeKind ?? null,
    tradeStatus: input.tradeStatus ?? null,
    title: input.title.trim(),
    bodyPlain: parts.filter(Boolean).join(" "),
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  };

  await resolveSearchAdapter(deps).upsertDocument(doc);
}

export async function syncReplySearchDocument(
  deps: SearchDeps,
  input: {
    replyPublicId: string;
    topicPublicId: string;
    floor: number;
    nodeSlug: string;
    topicTitle: string;
    authorUsernameLower: string | null;
    authorDisplayName: string;
    topicType?: string;
    tradeKind?: string | null;
    tradeStatus?: string | null;
    bodyMarkdown: string;
    appendMarkdowns?: string[];
    createdAt?: Date;
    updatedAt?: Date;
  }
): Promise<void> {
  const parts = [stripMarkdownToPlainText(input.bodyMarkdown)];
  for (const appendMd of input.appendMarkdowns ?? []) {
    const cleaned = stripMarkdownToPlainText(appendMd);
    if (cleaned) {
      parts.push(cleaned);
    }
  }

  const doc: SearchDocumentInput = {
    docType: "reply",
    docPublicId: input.replyPublicId,
    topicPublicId: input.topicPublicId,
    floor: input.floor,
    nodeSlug: input.nodeSlug,
    authorUsernameLower: input.authorUsernameLower,
    authorDisplayName: input.authorDisplayName,
    topicType: input.topicType ?? "discussion",
    tradeKind: input.tradeKind ?? null,
    tradeStatus: input.tradeStatus ?? null,
    title: input.topicTitle.trim(),
    bodyPlain: parts.filter(Boolean).join(" "),
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  };

  await resolveSearchAdapter(deps).upsertDocument(doc);
}

export async function removeSearchDocument(
  deps: SearchDeps,
  docType: SearchDocType,
  docPublicId: string
): Promise<void> {
  await resolveSearchAdapter(deps).deleteDocument(docType, docPublicId);
}

export async function removeTopicSearchDocuments(
  deps: SearchDeps,
  topicPublicId: string
): Promise<void> {
  await resolveSearchAdapter(deps).deleteByTopicPublicId(topicPublicId);
}

export async function searchPublicContent(
  deps: SearchDeps,
  query: SearchQueryInput
): Promise<SearchResultPage> {
  return resolveSearchAdapter(deps).search(query);
}
