import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { claimTransactionCompletion, getMarketplaceDeps } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const claimSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, claimSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const transaction = await claimTransactionCompletion(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      note: parsed.data.note,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 201 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "发起完成确认声明失败");
  }
}
