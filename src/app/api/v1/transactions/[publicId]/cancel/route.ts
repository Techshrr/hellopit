import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { cancelTradeTransaction, getMarketplaceDeps } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const cancelSchema = z.object({
  reason: z.string().trim().min(2, "取消原因至少需要 2 个字符").max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, cancelSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const transaction = await cancelTradeTransaction(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      reason: parsed.data.reason,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "终止交易记录失败");
  }
}
