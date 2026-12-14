import { enforceCsrf, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { getMarketplaceDeps, revokeTransactionContact } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string; contactPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId, contactPublicId } = await context.params;
  try {
    const transaction = await revokeTransactionContact(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      contactPublicId: decodeURIComponent(contactPublicId),
      actorAccountId: authRes.auth.accountId,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "撤回联系方式授权失败");
  }
}
