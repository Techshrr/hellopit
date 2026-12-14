import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { getTradeTransactionDetail } from "@/modules/marketplace";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId } = await context.params;
  try {
    const transaction = await getTradeTransactionDetail(
      getDb(),
      decodeURIComponent(publicId),
      authRes.auth.accountId
    );
    return jsonNoStore({ transaction }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "查询交易详情失败");
  }
}
