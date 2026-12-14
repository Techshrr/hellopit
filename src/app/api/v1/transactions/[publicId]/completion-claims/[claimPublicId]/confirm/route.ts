import { enforceCsrf, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { confirmTransactionCompletion, getMarketplaceDeps } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string; claimPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId, claimPublicId } = await context.params;
  try {
    const transaction = await confirmTransactionCompletion(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      claimPublicId: decodeURIComponent(claimPublicId),
      actorAccountId: authRes.auth.accountId,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "确认交易完成失败");
  }
}
