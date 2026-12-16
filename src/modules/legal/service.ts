import crypto from "node:crypto";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { resolveLocaleOrDefault, type LanguageCode } from "@/shared/i18n";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  DEFAULT_LEGAL_POLICY_DRAFTS,
  DRAFT_POLICY_VERSION,
} from "./default-policies";
import { LegalError } from "./errors";
import {
  consentRecords,
  legalAcceptances,
  legalDocuments,
  legalDocumentVersions,
} from "./schema";

export type LegalScope =
  | "registration"
  | "community_write"
  | "merchant_onboarding"
  | "trade_action";

export type LegalAcceptanceType =
  | "contract_terms"
  | "privacy_acknowledgement"
  | "disclaimer";

export interface LegalCatalogEntrySpec {
  slug: string;
  docType:
    | "terms_of_service"
    | "privacy_policy"
    | "acceptable_use_policy"
    | "merchant_terms"
    | "trade_disclaimer"
    | "ip_copyright_policy"
    | "content_reporting_policy"
    | "cookie_policy";
  defaultTitleZhCn: string;
  defaultTitleEn: string;
  requiredAtScope: "registration" | "merchant_onboarding" | "trade_action" | "informational";
  acceptanceType: LegalAcceptanceType;
  engineeringTemplateNoticeZhCn: string;
}

/**
 * 规范要求的 8 份独立法律政策文档固定目录（V2-T04）。
 * 默认初始化为结合 HelloPit 实际业务编写的 `0.9.0-draft` 完整中文草案，
 * 正式商业生效版本须由运营方确认待定要素并经执业律师审核后通过 Admin 不可变发布。
 */
export const LEGAL_DOCUMENT_CATALOG: readonly LegalCatalogEntrySpec[] = [
  {
    slug: "terms-of-service",
    docType: "terms_of_service",
    defaultTitleZhCn: "服务条款",
    defaultTitleEn: "Terms of Service",
    requiredAtScope: "registration",
    acceptanceType: "contract_terms",
    engineeringTemplateNoticeZhCn:
      "约定您注册、登录、参与社区讨论及使用商家主页与轻量交易协作工具的权利义务与平台责任边界。",
  },
  {
    slug: "privacy-policy",
    docType: "privacy_policy",
    defaultTitleZhCn: "隐私政策",
    defaultTitleEn: "Privacy Policy",
    requiredAtScope: "registration",
    acceptanceType: "privacy_acknowledgement",
    engineeringTemplateNoticeZhCn:
      "说明个人数据收集、加密存储、第三方服务使用及用户导出、更正和注销账号权利。",
  },
  {
    slug: "acceptable-use-policy",
    docType: "acceptable_use_policy",
    defaultTitleZhCn: "可接受使用政策",
    defaultTitleEn: "Acceptable Use Policy",
    requiredAtScope: "registration",
    acceptanceType: "contract_terms",
    engineeringTemplateNoticeZhCn:
      "明确社区与交易区禁止发布的违法违规内容、反欺诈准则及技术安全红线。",
  },
  {
    slug: "merchant-terms",
    docType: "merchant_terms",
    defaultTitleZhCn: "商家服务条款",
    defaultTitleEn: "Merchant Terms",
    requiredAtScope: "merchant_onboarding",
    acceptanceType: "contract_terms",
    engineeringTemplateNoticeZhCn:
      "适用于企业商家与个人商家入驻认证、团队权限划分及合规经营的平台条款。",
  },
  {
    slug: "trade-disclaimer",
    docType: "trade_disclaimer",
    defaultTitleZhCn: "交易免责声明",
    defaultTitleEn: "Trade Disclaimer",
    requiredAtScope: "trade_action",
    acceptanceType: "disclaimer",
    engineeringTemplateNoticeZhCn:
      "阐明 HelloPit 轻量交易记录工具的技术中立边界：无站内支付、资金托管、担保或裁决。",
  },
  {
    slug: "ip-copyright-policy",
    docType: "ip_copyright_policy",
    defaultTitleZhCn: "知识产权与版权政策",
    defaultTitleEn: "Intellectual Property & Copyright Policy",
    requiredAtScope: "informational",
    acceptanceType: "privacy_acknowledgement",
    engineeringTemplateNoticeZhCn:
      "说明平台内容版权归属原则以及权利人提出侵权下架通知与反通知的标准流程。",
  },
  {
    slug: "content-reporting-policy",
    docType: "content_reporting_policy",
    defaultTitleZhCn: "内容举报与处理政策",
    defaultTitleEn: "Content Reporting Policy",
    requiredAtScope: "informational",
    acceptanceType: "privacy_acknowledgement",
    engineeringTemplateNoticeZhCn:
      "规范社区与交易异常举报的受理、核查、补证、联动治理边界及申诉复核机制。",
  },
  {
    slug: "cookie-policy",
    docType: "cookie_policy",
    defaultTitleZhCn: "Cookie 政策",
    defaultTitleEn: "Cookie Policy",
    requiredAtScope: "registration",
    acceptanceType: "privacy_acknowledgement",
    engineeringTemplateNoticeZhCn:
      "列明平台为维持登录会话安全、外观偏好及人机校验所必需的 Cookie 与浏览器本地存储。",
  },
];

const CATALOG_BY_SLUG = new Map(LEGAL_DOCUMENT_CATALOG.map((d) => [d.slug, d] as const));
const CATALOG_BY_TYPE = new Map(LEGAL_DOCUMENT_CATALOG.map((d) => [d.docType, d] as const));

export function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

/**
 * 幂等确保 8 项法定主文档及完整中文草案基线（non-major `0.9.0-draft`）存在：
 * - 若文档尚未初始化任何版本，或仅存在旧占位版本 `0.1.0-template` 时，幂等写入 `0.9.0-draft` 完整中文草案；
 * - 若管理员已发布任何其他版本（如 `1.0.0`），绝不覆盖或篡改；
 * - 不含任何未审批强制弹窗（Major Revision 须由 Admin 显式发布才会触发重签）。
 */
export async function ensureLegalCatalogSeeded(
  db: Database,
  clock: Clock = systemClock
): Promise<void> {
  const now = clock.now();
  for (const spec of LEGAL_DOCUMENT_CATALOG) {
    await db
      .insert(legalDocuments)
      .values({
        slug: spec.slug,
        docType: spec.docType,
        defaultTitleZhCn: spec.defaultTitleZhCn,
        requiredAtScope: spec.requiredAtScope,
        createdAt: now,
      })
      .onConflictDoNothing({ target: legalDocuments.slug });
  }

  const docRows = await db.select().from(legalDocuments);
  for (const doc of docRows) {
    const spec = CATALOG_BY_SLUG.get(doc.slug);
    if (!spec) continue;
    if (doc.defaultTitleZhCn !== spec.defaultTitleZhCn) {
      await db
        .update(legalDocuments)
        .set({ defaultTitleZhCn: spec.defaultTitleZhCn })
        .where(eq(legalDocuments.id, doc.id));
    }

    const existingVersions = await db
      .select({
        id: legalDocumentVersions.id,
        version: legalDocumentVersions.version,
      })
      .from(legalDocumentVersions)
      .where(eq(legalDocumentVersions.documentId, doc.id));

    const hasCustomOrDraftVersion = existingVersions.some(
      (v) => v.version !== "0.1.0-template"
    );

    if (!hasCustomOrDraftVersion) {
      const draft = DEFAULT_LEGAL_POLICY_DRAFTS[doc.slug];
      const title = draft?.title ?? spec.defaultTitleZhCn;
      const summary =
        draft?.summary ??
        "完整中文法律政策草案（待运营方确认主体与管辖要素并经执业律师审核后正式发布）";
      const zhBody =
        draft?.bodyMarkdown ??
        `# ${spec.defaultTitleZhCn}\n\n${spec.engineeringTemplateNoticeZhCn}\n`;
      await withPublicIdCollisionRetry(async (publicId) => {
        await db
          .insert(legalDocumentVersions)
          .values({
            publicId,
            documentId: doc.id,
            version: DRAFT_POLICY_VERSION,
            locale: "zh-CN",
            title,
            summary,
            bodyMarkdown: zhBody,
            contentSha256: sha256Hex(zhBody),
            isMajorRevision: false,
            effectiveAt: now,
            publishedAt: now,
            publishedByAccountId: null,
            createdAt: now,
          })
          .onConflictDoNothing();
      });
    }
  }
}

export interface LegalDocumentHistoryEntry {
  publicId: string;
  version: string;
  effectiveLocale: LanguageCode;
  title: string;
  summary: string;
  contentSha256: string;
  isMajorRevision: boolean;
  effectiveAt: string;
  publishedAt: string;
}

export interface PublishedLegalDocumentView {
  slug: string;
  docType: string;
  requiredAtScope: string;
  defaultTitleZhCn: string;
  activeVersion: {
    publicId: string;
    version: string;
    requestedLocale: LanguageCode;
    effectiveLocale: LanguageCode;
    fallbackUsed: boolean;
    title: string;
    summary: string;
    bodyMarkdown: string;
    contentSha256: string;
    isMajorRevision: boolean;
    effectiveAt: string;
    publishedAt: string;
  } | null;
  acceptedByViewer?: boolean;
  versionHistory?: LegalDocumentHistoryEntry[];
}

export async function listPublicLegalDocuments(
  db: Database,
  options: {
    locale?: string | null;
    accountId?: number | null;
    clock?: Clock;
  } = {}
): Promise<PublishedLegalDocumentView[]> {
  const clock = options.clock ?? systemClock;
  const now = clock.now();
  await ensureLegalCatalogSeeded(db, clock);

  const requestedLocale = resolveLocaleOrDefault(options.locale);
  const docs = await db.select().from(legalDocuments);
  const effectiveVersions = await db
    .select()
    .from(legalDocumentVersions)
    .where(lte(legalDocumentVersions.effectiveAt, now))
    .orderBy(desc(legalDocumentVersions.effectiveAt), desc(legalDocumentVersions.id));

  let acceptedVersionIds = new Set<number>();
  if (options.accountId) {
    const accRows = await db
      .select({ versionId: legalAcceptances.documentVersionId })
      .from(legalAcceptances)
      .where(eq(legalAcceptances.accountId, options.accountId));
    acceptedVersionIds = new Set(accRows.map((a) => a.versionId));
  }

  return docs.map((doc) => {
    const forDoc = effectiveVersions.filter((v) => v.documentId === doc.id);
    // 先取该文档最新版本号，再按请求语言 -> 回退 zh-CN 解析，严禁跨版本号混淆语言
    const latestOverall = forDoc[0] ?? null;
    let picked = latestOverall;
    let fallbackUsed = false;

    if (latestOverall) {
      const sameVersionRows = forDoc.filter((v) => v.version === latestOverall.version);
      const exactLocale = sameVersionRows.find((v) => v.locale === requestedLocale);
      if (exactLocale) {
        picked = exactLocale;
      } else {
        const zhFallback = sameVersionRows.find((v) => v.locale === "zh-CN");
        if (zhFallback) {
          picked = zhFallback;
          fallbackUsed = requestedLocale !== "zh-CN";
        }
      }
    }

    return {
      slug: doc.slug,
      docType: doc.docType,
      requiredAtScope: doc.requiredAtScope,
      defaultTitleZhCn: doc.defaultTitleZhCn,
      activeVersion: picked
        ? {
            publicId: picked.publicId,
            version: picked.version,
            requestedLocale,
            effectiveLocale: resolveLocaleOrDefault(picked.locale),
            fallbackUsed,
            title: picked.title,
            summary: picked.summary,
            bodyMarkdown: picked.bodyMarkdown,
            contentSha256: picked.contentSha256,
            isMajorRevision: picked.isMajorRevision,
            effectiveAt: picked.effectiveAt.toISOString(),
            publishedAt: picked.publishedAt.toISOString(),
          }
        : null,
      ...(options.accountId
        ? { acceptedByViewer: picked ? acceptedVersionIds.has(picked.id) : true }
        : {}),
    };
  });
}

export async function getPublicLegalDocumentBySlug(
  db: Database,
  slug: string,
  options: {
    locale?: string | null;
    accountId?: number | null;
    clock?: Clock;
  } = {}
): Promise<PublishedLegalDocumentView> {
  const all = await listPublicLegalDocuments(db, options);
  const found = all.find((d) => d.slug === slug);
  if (!found) {
    throw new LegalError("LEGAL_DOCUMENT_NOT_FOUND", 404, "未找到对应的法律政策文档");
  }

  const clock = options.clock ?? systemClock;
  const now = clock.now();
  const docRow = await db
    .select({ id: legalDocuments.id })
    .from(legalDocuments)
    .where(eq(legalDocuments.slug, slug))
    .limit(1);

  if (docRow.length === 0) return found;

  const historyRows = await db
    .select()
    .from(legalDocumentVersions)
    .where(
      and(
        eq(legalDocumentVersions.documentId, docRow[0]!.id),
        lte(legalDocumentVersions.effectiveAt, now)
      )
    )
    .orderBy(desc(legalDocumentVersions.effectiveAt), desc(legalDocumentVersions.id));

  const versionHistory: LegalDocumentHistoryEntry[] = historyRows
    .filter((row) => row.version !== "0.1.0-template")
    .map((row) => ({
      publicId: row.publicId,
      version: row.version,
      effectiveLocale: resolveLocaleOrDefault(row.locale),
      title: row.title,
      summary: row.summary,
      contentSha256: row.contentSha256,
      isMajorRevision: row.isMajorRevision,
      effectiveAt: row.effectiveAt.toISOString(),
      publishedAt: row.publishedAt.toISOString(),
    }));

  return {
    ...found,
    versionHistory,
  };
}

export async function publishLegalDocumentVersion(
  deps: { db: Database; clock?: Clock },
  input: {
    actorAccountId: number;
    slug: string;
    version: string;
    locale: "zh-CN" | "en";
    title: string;
    summary: string;
    bodyMarkdown: string;
    isMajorRevision: boolean;
    effectiveAt?: Date;
  }
): Promise<{
  publicId: string;
  slug: string;
  docType: string;
  version: string;
  locale: string;
  contentSha256: string;
  isMajorRevision: boolean;
  effectiveAt: string;
}> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  await ensureLegalCatalogSeeded(deps.db, clock);

  const spec = CATALOG_BY_SLUG.get(input.slug);
  if (!spec) {
    throw new LegalError("LEGAL_DOCUMENT_NOT_FOUND", 404, "未知的法律文档 slug");
  }
  const version = input.version.trim();
  const title = input.title.trim();
  const bodyMarkdown = input.bodyMarkdown.trim();
  if (!version || version.length > 32 || !title || !bodyMarkdown) {
    throw new LegalError("INVALID_LEGAL_VERSION", 400, "版本号、标题与正文内容均不能为空");
  }

  const docRows = await deps.db
    .select({ id: legalDocuments.id, docType: legalDocuments.docType })
    .from(legalDocuments)
    .where(eq(legalDocuments.slug, input.slug))
    .limit(1);
  const doc = docRows[0];
  if (!doc) {
    throw new LegalError("LEGAL_DOCUMENT_NOT_FOUND", 404, "法律文档主记录不存在");
  }

  // 检查不可变规则：同 (document_id, version, locale) 禁止原位覆写
  const existing = await deps.db
    .select({ id: legalDocumentVersions.id })
    .from(legalDocumentVersions)
    .where(
      and(
        eq(legalDocumentVersions.documentId, doc.id),
        eq(legalDocumentVersions.version, version),
        eq(legalDocumentVersions.locale, input.locale)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    throw new LegalError(
      "LEGAL_VERSION_IMMUTABLE",
      409,
      "该版本及语言下的法律文档已发布，严禁原位修改或覆盖，请升级版本号发布新版本"
    );
  }

  const contentSha256 = sha256Hex(bodyMarkdown);
  const effectiveAt = input.effectiveAt ?? now;

  const created = await withPublicIdCollisionRetry(async (publicId) => {
    const inserted = await deps.db
      .insert(legalDocumentVersions)
      .values({
        publicId,
        documentId: doc.id,
        version,
        locale: input.locale,
        title,
        summary: input.summary.trim(),
        bodyMarkdown,
        contentSha256,
        isMajorRevision: input.isMajorRevision,
        effectiveAt,
        publishedAt: now,
        publishedByAccountId: input.actorAccountId,
        createdAt: now,
      })
      .returning();
    return inserted[0]!;
  });

  return {
    publicId: created.publicId,
    slug: input.slug,
    docType: doc.docType,
    version: created.version,
    locale: created.locale,
    contentSha256: created.contentSha256,
    isMajorRevision: created.isMajorRevision,
    effectiveAt: created.effectiveAt.toISOString(),
  };
}

export async function recordRegistrationLegalAcceptances(
  db: Database,
  input: {
    accountId: number;
    ipAddress?: string | null;
    userAgent?: string | null;
    clock?: Clock;
  }
): Promise<{ acceptedCount: number; slugs: string[] }> {
  const clock = input.clock ?? systemClock;
  await ensureLegalCatalogSeeded(db, clock);
  const docs = await listPublicLegalDocuments(db, { locale: "zh-CN", clock });
  const items = docs
    .filter((doc) => doc.requiredAtScope === "registration" && doc.activeVersion !== null)
    .map((doc) => ({
      slug: doc.slug,
      version: doc.activeVersion!.version,
      locale: doc.activeVersion!.effectiveLocale,
    }));

  if (items.length === 0) {
    return { acceptedCount: 0, slugs: [] };
  }

  const res = await recordLegalAcceptances(
    { db, clock },
    {
      accountId: input.accountId,
      actionContext: "registration",
      items,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    }
  );
  return {
    acceptedCount: res.acceptedCount,
    slugs: items.map((item) => item.slug),
  };
}

export async function recordLegalAcceptances(
  deps: { db: Database; clock?: Clock },
  input: {
    accountId: number;
    merchantId?: number | null;
    actionContext: "registration" | "major_reacceptance" | "merchant_onboarding" | "trade_action";
    items: Array<{ slug: string; version: string; locale?: string }>;
    ipAddress?: string | null;
    userAgent?: string | null;
    optionalConsents?: Array<{
      category: "cookie_preferences" | "product_updates_marketing" | "analytics";
      granted: boolean;
      locale?: string;
    }>;
  }
): Promise<{ acceptedCount: number }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  await ensureLegalCatalogSeeded(deps.db, clock);

  if (input.items.length === 0) {
    throw new LegalError("INVALID_ACCEPTANCE_ITEMS", 400, "请提供至少一项要确认的法律文档版本");
  }

  const ipHash = input.ipAddress ? sha256Hex(input.ipAddress) : null;
  const userAgentHash = input.userAgent ? sha256Hex(input.userAgent) : null;

  let acceptedCount = 0;
  await deps.db.transaction(async (tx) => {
    for (const item of input.items) {
      const spec = CATALOG_BY_SLUG.get(item.slug);
      if (!spec) {
        throw new LegalError("LEGAL_DOCUMENT_NOT_FOUND", 404, `未知法律文档: ${item.slug}`);
      }
      const docRows = await tx
        .select({ id: legalDocuments.id, docType: legalDocuments.docType })
        .from(legalDocuments)
        .where(eq(legalDocuments.slug, item.slug))
        .limit(1);
      const doc = docRows[0];
      if (!doc) {
        throw new LegalError("LEGAL_DOCUMENT_NOT_FOUND", 404, `法律文档不存在: ${item.slug}`);
      }

      const targetLocale = resolveLocaleOrDefault(item.locale);
      const verRows = await tx
        .select()
        .from(legalDocumentVersions)
        .where(
          and(
            eq(legalDocumentVersions.documentId, doc.id),
            eq(legalDocumentVersions.version, item.version.trim())
          )
        );
      const matchedVer =
        verRows.find((v) => v.locale === targetLocale) ??
        verRows.find((v) => v.locale === "zh-CN") ??
        verRows[0];

      if (!matchedVer) {
        throw new LegalError(
          "LEGAL_VERSION_NOT_FOUND",
          404,
          `未找到法律文档 ${item.slug} 的对应版本 ${item.version}`
        );
      }

      await withPublicIdCollisionRetry(async (publicId) => {
        await tx
          .insert(legalAcceptances)
          .values({
            publicId,
            accountId: input.accountId,
            merchantId: input.merchantId ?? null,
            documentId: doc.id,
            documentVersionId: matchedVer.id,
            docType: doc.docType,
            version: matchedVer.version,
            locale: matchedVer.locale,
            acceptanceType: spec.acceptanceType,
            actionContext: input.actionContext,
            ipHash,
            userAgentHash,
            acceptedAt: now,
          })
          .onConflictDoNothing();
      });
      acceptedCount += 1;
    }

    if (input.optionalConsents && input.optionalConsents.length > 0) {
      for (const c of input.optionalConsents) {
        await withPublicIdCollisionRetry(async (publicId) => {
          await tx.insert(consentRecords).values({
            publicId,
            accountId: input.accountId,
            anonymousSubjectHash: null,
            consentCategory: c.category,
            granted: c.granted,
            locale: resolveLocaleOrDefault(c.locale),
            recordedAt: now,
          });
        });
      }
    }
  });

  return { acceptedCount };
}

function getScopesCheckedAtOperation(opScope: LegalScope): string[] {
  if (opScope === "community_write") {
    return ["registration"];
  }
  if (opScope === "merchant_onboarding") {
    return ["registration", "merchant_onboarding"];
  }
  if (opScope === "trade_action") {
    return ["registration", "trade_action"];
  }
  return ["registration"];
}

/**
 * 重大法律修订重签拦截门禁（V2-T04）：
 * 当存在已生效（`effective_at <= now`）且标明 `is_major_revision = true` 的最新版本、
 * 且用户尚未对该最新版本签署 `legal_acceptances` 时，抛出 `409 LEGAL_ACCEPTANCE_REQUIRED`（含待签清单）；
 * 必须放行的路径（公开浏览、退出登录、退订、隐私请求、自主注销、法律查看与签署）绝不调用此守卫。
 */
export async function assertRequiredLegalAcceptances(
  db: Database,
  accountId: number,
  scope: LegalScope,
  options: { merchantId?: number | null; clock?: Clock } = {}
): Promise<void> {
  const clock = options.clock ?? systemClock;
  const now = clock.now();
  const targetDocScopes = getScopesCheckedAtOperation(scope);

  const relevantDocs = await db
    .select()
    .from(legalDocuments)
    .where(inArray(legalDocuments.requiredAtScope, targetDocScopes));

  if (relevantDocs.length === 0) return;

  const docIds = relevantDocs.map((d) => d.id);
  const allVersions = await db
    .select()
    .from(legalDocumentVersions)
    .where(
      and(
        inArray(legalDocumentVersions.documentId, docIds),
        lte(legalDocumentVersions.effectiveAt, now)
      )
    )
    .orderBy(desc(legalDocumentVersions.effectiveAt), desc(legalDocumentVersions.id));

  // 对每个文档找出当前最新生效版本；若该最新版本号带有 isMajorRevision=true，检查用户是否已接受过该版本号
  const latestMajorDocs: Array<{
    docId: number;
    slug: string;
    docType: string;
    version: string;
    title: string;
  }> = [];

  for (const doc of relevantDocs) {
    const latestVer = allVersions.find((v) => v.documentId === doc.id);
    if (!latestVer || !latestVer.isMajorRevision) continue;
    latestMajorDocs.push({
      docId: doc.id,
      slug: doc.slug,
      docType: doc.docType,
      version: latestVer.version,
      title: latestVer.title,
    });
  }

  if (latestMajorDocs.length === 0) {
    return;
  }

  const userAcceptances = await db
    .select({
      docType: legalAcceptances.docType,
      version: legalAcceptances.version,
    })
    .from(legalAcceptances)
    .where(eq(legalAcceptances.accountId, accountId));

  const missing = latestMajorDocs.filter(
    (reqDoc) =>
      !userAcceptances.some(
        (a) => a.docType === reqDoc.docType && a.version === reqDoc.version
      )
  );

  if (missing.length > 0) {
    const summaryList = missing.map((m) => `《${m.title}》(${m.version})`).join("、");
    throw new LegalError(
      "LEGAL_ACCEPTANCE_REQUIRED",
      409,
      `平台已发布重大政策更新：${summaryList}，请先审阅并确认接受后再继续操作`,
      {
        pendingDocuments: missing.map((m) => ({
          slug: m.slug,
          docType: m.docType,
          version: m.version,
          title: m.title,
        })),
      }
    );
  }
}

export function isKnownLegalDocType(raw: string): boolean {
  return CATALOG_BY_TYPE.has(raw as LegalCatalogEntrySpec["docType"]);
}
