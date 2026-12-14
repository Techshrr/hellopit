import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { getMarketplaceDeps, replyToTradeReview } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const replySchema = z.object({
  replyBody: z.string().trim().min(2, "回复内容至少需要 2 个字符").max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ reviewPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, replySchema);
  if ("response" in parsed) return parsed.response;

  const { reviewPublicId } = await context.params;
  try {
    const review = await replyToTradeReview(getMarketplaceDeps(), {
      reviewPublicId: decodeURIComponent(reviewPublicId),
      actorAccountId: authRes.auth.accountId,
      replyBody: parsed.data.replyBody,
    });
    return jsonNoStore({ ok: true, review }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "提交评价公开回复失败");
  }
}
