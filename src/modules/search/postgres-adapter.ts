import { and, desc, eq, or, sql, type SQL } from "drizzle-orm";
import type { Database } from "@/shared/db";
import type {
  SearchDocType,
  SearchDocumentInput,
  SearchEngineAdapter,
  SearchHit,
  SearchQueryInput,
  SearchResultPage,
} from "./adapter";
import { searchDocuments } from "./schema";

const SAFE_TS_CONFIG_REGEX = /^[a-z0-9_]+$/i;

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

function buildExcerpt(
  title: string,
  bodyPlain: string,
  query: string,
  maxLen = 160
): string {
  const source = bodyPlain.trim() || title.trim();
  if (!source) return "";

  const lowerSource = source.toLowerCase();
  const lowerQuery = query.trim().toLowerCase();
  const matchIdx = lowerQuery ? lowerSource.indexOf(lowerQuery) : -1;

  if (matchIdx <= 30) {
    return source.length > maxLen ? `${source.slice(0, maxLen)}…` : source;
  }

  const start = Math.max(0, matchIdx - 30);
  const slice = source.slice(start, start + maxLen);
  const prefix = start > 0 ? "…" : "";
  const suffix = start + maxLen < source.length ? "…" : "";
  return `${prefix}${slice}${suffix}`;
}

export class PostgresSearchAdapter implements SearchEngineAdapter {
  private readonly tsConfig: string;

  constructor(
    private readonly db: Database,
    tsConfig = "simple"
  ) {
    if (!SAFE_TS_CONFIG_REGEX.test(tsConfig)) {
      throw new Error(`Invalid PostgreSQL text search config: ${tsConfig}`);
    }
    this.tsConfig = tsConfig;
  }

  async upsertDocument(doc: SearchDocumentInput): Promise<void> {
    const now = doc.updatedAt ?? new Date();
    const createdAt = doc.createdAt ?? now;

    await this.db
      .insert(searchDocuments)
      .values({
        docType: doc.docType,
        docPublicId: doc.docPublicId,
        topicPublicId: doc.topicPublicId,
        floor: doc.floor,
        nodeSlug: doc.nodeSlug,
        authorUsernameLower: doc.authorUsernameLower,
        authorDisplayName: doc.authorDisplayName,
        topicType: doc.topicType ?? "discussion",
        tradeKind: doc.tradeKind ?? null,
        tradeStatus: doc.tradeStatus ?? null,
        title: doc.title,
        bodyPlain: doc.bodyPlain,
        createdAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [searchDocuments.docType, searchDocuments.docPublicId],
        set: {
          topicPublicId: doc.topicPublicId,
          floor: doc.floor,
          nodeSlug: doc.nodeSlug,
          authorUsernameLower: doc.authorUsernameLower,
          authorDisplayName: doc.authorDisplayName,
          topicType: doc.topicType ?? "discussion",
          tradeKind: doc.tradeKind ?? null,
          tradeStatus: doc.tradeStatus ?? null,
          title: doc.title,
          bodyPlain: doc.bodyPlain,
          updatedAt: now,
        },
      });
  }

  async deleteDocument(docType: SearchDocType, docPublicId: string): Promise<void> {
    await this.db
      .delete(searchDocuments)
      .where(
        and(
          eq(searchDocuments.docType, docType),
          eq(searchDocuments.docPublicId, docPublicId)
        )
      );
  }

  async deleteByTopicPublicId(topicPublicId: string): Promise<void> {
    await this.db
      .delete(searchDocuments)
      .where(eq(searchDocuments.topicPublicId, topicPublicId));
  }

  async search(query: SearchQueryInput): Promise<SearchResultPage> {
    const q = query.q.trim();
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 20));

    if (
      !q &&
      !query.nodeSlug &&
      !query.author &&
      !query.topicType &&
      !query.tradeKind &&
      !query.tradeStatus
    ) {
      return { items: [], total: 0, page, pageSize, hasMore: false };
    }

    const conditions: SQL[] = [];

    if (query.nodeSlug?.trim()) {
      conditions.push(eq(searchDocuments.nodeSlug, query.nodeSlug.trim().toLowerCase()));
    }
    if (query.author?.trim()) {
      conditions.push(
        eq(searchDocuments.authorUsernameLower, query.author.trim().toLowerCase())
      );
    }
    if (query.docType) {
      conditions.push(eq(searchDocuments.docType, query.docType));
    }
    if (query.topicType?.trim()) {
      conditions.push(eq(searchDocuments.topicType, query.topicType.trim()));
    }
    if (query.tradeKind?.trim()) {
      conditions.push(eq(searchDocuments.tradeKind, query.tradeKind.trim()));
    }
    if (query.tradeStatus?.trim()) {
      conditions.push(eq(searchDocuments.tradeStatus, query.tradeStatus.trim()));
    }

    const regConfig = sql.raw(`'${this.tsConfig}'::regconfig`);
    let rankExpr: SQL = sql`1`;

    if (q) {
      const likePattern = `%${escapeLikePattern(q)}%`;
      const ftsMatch = sql`to_tsvector(${regConfig}, COALESCE(${searchDocuments.title}, '') || ' ' || ${searchDocuments.bodyPlain}) @@ plainto_tsquery(${regConfig}, ${q})`;
      const titleLike = sql`${searchDocuments.title} ILIKE ${likePattern} ESCAPE '\\'`;
      const bodyLike = sql`${searchDocuments.bodyPlain} ILIKE ${likePattern} ESCAPE '\\'`;

      const textMatch = or(ftsMatch, titleLike, bodyLike);
      if (textMatch) {
        conditions.push(textMatch);
      }

      rankExpr = sql`CASE WHEN ${titleLike} THEN 3 WHEN ${ftsMatch} THEN 2 ELSE 1 END`;
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRows, rows] = await Promise.all([
      this.db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(searchDocuments)
        .where(whereClause),
      this.db
        .select()
        .from(searchDocuments)
        .where(whereClause)
        .orderBy(desc(rankExpr), desc(searchDocuments.createdAt), desc(searchDocuments.id))
        .limit(pageSize + 1)
        .offset((page - 1) * pageSize),
    ]);

    const total = Number(countRows[0]?.count ?? 0);
    const hasMore = rows.length > pageSize;
    const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

    const items: SearchHit[] = pageRows.map((row) => ({
      docType: row.docType === "reply" ? "reply" : "topic",
      docPublicId: row.docPublicId,
      topicPublicId: row.topicPublicId,
      floor: row.floor,
      nodeSlug: row.nodeSlug,
      authorUsername: row.authorUsernameLower,
      authorDisplayName: row.authorDisplayName,
      topicType: row.topicType,
      tradeKind: row.tradeKind,
      tradeStatus: row.tradeStatus,
      title: row.title,
      excerpt: buildExcerpt(row.title, row.bodyPlain, q),
      createdAt: row.createdAt.toISOString(),
    }));

    return { items, total, page, pageSize, hasMore };
  }
}
