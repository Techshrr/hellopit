import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import { addTransactionProgressUpdate, getMarketplaceDeps } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const progressSchema = z.object({
  body: z.string().trim().min(2).max(1000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, progressSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const transaction = await addTransactionProgressUpdate(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      body: parsed.data.body,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 201 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "追加交易进度备注失败");
  }
}
