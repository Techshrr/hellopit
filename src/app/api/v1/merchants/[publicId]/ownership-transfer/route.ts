import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getMerchantDeps,
  initiateOwnershipTransfer,
} from "@/modules/merchant";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

const initiateTransferSchema = z.object({
  targetAccountPublicId: z.string().trim().min(4).max(32),
  downgradePreviousOwnerTo: z.enum(["trade_manager", "revoked"]).default("trade_manager"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, initiateTransferSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await initiateOwnershipTransfer(getMerchantDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      actorSessionPublicId: authRes.auth.sessionPublicId,
      targetAccountPublicId: parsed.data.targetAccountPublicId,
      downgradePreviousOwnerTo: parsed.data.downgradePreviousOwnerTo ?? "trade_manager",
    });
    return jsonNoStore({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
