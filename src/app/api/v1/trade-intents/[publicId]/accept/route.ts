import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { acceptTradeIntent, getMarketplaceDeps } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";
import { handleMarketplaceRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

const acceptSchema = z.object({
  confirmMultiTransaction: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, acceptSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const outcome = await acceptTradeIntent(getMarketplaceDeps(), {
      intentPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      confirmMultiTransaction: Boolean(parsed.data.confirmMultiTransaction),
    });
    return jsonNoStore({ ok: true, ...outcome }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "接受交易意向失败");
  }
}
