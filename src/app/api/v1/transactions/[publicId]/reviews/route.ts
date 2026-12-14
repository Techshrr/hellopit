import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import {
  getMarketplaceDeps,
  getTransactionReviewsForParticipant,
  submitTradeReview,
  TRADE_REVIEW_SENTIMENTS,
} from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const submitReviewSchema = z.object({
  sentiment: z.enum(TRADE_REVIEW_SENTIMENTS),
  comment: z.string().trim().min(2, "评价正文至少需要 2 个字符").max(1000),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId } = await context.params;
  try {
    const reviews = await getTransactionReviewsForParticipant(
      getMarketplaceDeps(),
      decodeURIComponent(publicId),
      authRes.auth.accountId
    );
    return jsonNoStore({ ok: true, reviews }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "读取交易评价失败");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, submitReviewSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const reviews = await submitTradeReview(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      sentiment: parsed.data.sentiment,
      comment: parsed.data.comment,
    });
    return jsonNoStore({ ok: true, reviews }, { status: 201 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "提交双盲交易评价失败");
  }
}
