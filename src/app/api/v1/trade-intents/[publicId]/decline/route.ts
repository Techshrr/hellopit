import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { declineTradeIntent, getMarketplaceDeps } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";
import { handleMarketplaceRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

const declineSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, declineSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const intent = await declineTradeIntent(getMarketplaceDeps(), {
      intentPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      reason: parsed.data.reason,
    });
    return jsonNoStore({ ok: true, intent }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "拒绝交易意向失败");
  }
}
