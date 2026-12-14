import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { getMarketplaceDeps, rejectCompletionClaim } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const rejectSchema = z.object({
  reason: z.string().trim().min(2, "退回原因至少需要 2 个字符").max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string; claimPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, rejectSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId, claimPublicId } = await context.params;
  try {
    const transaction = await rejectCompletionClaim(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      claimPublicId: decodeURIComponent(claimPublicId),
      actorAccountId: authRes.auth.accountId,
      reason: parsed.data.reason,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "退回完成声明失败");
  }
}
