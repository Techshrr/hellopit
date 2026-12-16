import { z } from "zod";
import {
  CONTACT_VISIBILITIES,
  createTopic,
  DiscussionError,
  getDiscussionDeps,
  listTopics,
  TRADE_KINDS,
  TRADE_STATUSES,
  type TopicSortMode,
  type TradeKind,
  type TradeStatus,
} from "@/modules/discussion";
import { TRADE_CURRENCIES } from "@/shared/config/v1-defaults";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  parseJsonBody,
  readSessionTokenFromRequest,
  requireVerifiedMember,
} from "../auth/_lib";
import { enforceLegalAcceptanceGate } from "../legal/_lib";

export const dynamic = "force-dynamic";

const tradeCreateSchema = z.object({
  tradeKind: z.enum(TRADE_KINDS),
  priceAmount: z.string().trim().max(32).nullable().optional(),
  currency: z.enum(TRADE_CURRENCIES).nullable().optional(),
  isNegotiable: z.boolean().optional(),
  contactInfo: z.string().trim().max(300).nullable().optional(),
  contactVisibility: z.enum(CONTACT_VISIBILITIES).optional(),
});

const createTopicSchema = z.object({
  nodeSlug: z.string().min(1, "请选择目标 Node"),
  title: z.string().min(1, "请输入标题").max(160),
  bodyMarkdown: z.string().min(1, "请输入正文内容").max(50_000),
  mediaAssetPublicIds: z.array(z.string().min(1)).max(20).optional(),
  trade: tradeCreateSchema.optional(),
  partyType: z.enum(["member", "merchant"]).optional(),
  merchantPublicId: z.string().trim().max(64).optional(),
});

function parseSortParam(raw: string | null): TopicSortMode {
  if (raw === "latest" || raw === "hot") {
    return raw;
  }
  return "active";
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sort = parseSortParam(searchParams.get("sort"));
  const tabSlug = searchParams.get("tab")?.trim() || undefined;
  const nodeSlug = searchParams.get("node")?.trim() || undefined;
  const rawKind = searchParams.get("tradeKind")?.trim();
  const tradeKind = TRADE_KINDS.includes(rawKind as TradeKind)
    ? (rawKind as TradeKind)
    : undefined;
  const rawStatus = searchParams.get("tradeStatus")?.trim();
  const tradeStatus = TRADE_STATUSES.includes(rawStatus as TradeStatus)
    ? (rawStatus as TradeStatus)
    : undefined;
  const page = Number(searchParams.get("page") ?? "1") || 1;
  const pageSize = Number(searchParams.get("pageSize") ?? "25") || 25;
  const excludePinned = searchParams.get("excludePinned") === "true";

  const db = getDb();
  const rawToken = readSessionTokenFromRequest(request);
  const access = rawToken
    ? await resolveViewerAccess(getIdentityDeps(), rawToken)
    : ({ state: "anonymous" } as const);
  const excludeTopicIds =
    access.state === "verified"
      ? await listIgnoredTopicIds(db, access.auth.accountId)
      : undefined;

  const data = await listTopics(db, {
    sort,
    tabSlug,
    nodeSlug,
    tradeKind,
    tradeStatus,
    excludeTopicIds,
    excludePinned,
    page,
    pageSize,
  });

  return jsonNoStore(data, { status: 200 });
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, createTopicSchema);
  if ("response" in parsed) return parsed.response;

  const legalError = await enforceLegalAcceptanceGate(
    authRes.auth.accountId,
    parsed.data.trade ? "trade_action" : "community_write"
  );
  if (legalError) return legalError;

  try {
    const topic = await createTopic(getDiscussionDeps(), {
      authorAccountId: authRes.auth.accountId,
      authorTrustLevel: authRes.auth.user.trustLevel,
      nodeSlug: parsed.data.nodeSlug,
      title: parsed.data.title,
      bodyMarkdown: parsed.data.bodyMarkdown,
      mediaAssetPublicIds: parsed.data.mediaAssetPublicIds,
      trade: parsed.data.trade,
      partyType: parsed.data.partyType,
      merchantPublicId: parsed.data.merchantPublicId,
    });

    return jsonNoStore({ topic }, { status: 201 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "发布 Topic 失败，请稍后重试" } },
      { status: 500 }
    );
  }
}
