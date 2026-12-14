import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { getMarketplaceDeps, withdrawCompletionClaim } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const withdrawSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string; claimPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, withdrawSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId, claimPublicId } = await context.params;
  try {
    const transaction = await withdrawCompletionClaim(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      claimPublicId: decodeURIComponent(claimPublicId),
      actorAccountId: authRes.auth.accountId,
      reason: parsed.data.reason,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "撤回完成声明失败");
  }
}
