import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  acceptOwnershipTransfer,
  getMerchantDeps,
} from "@/modules/merchant";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../../_lib";

export const dynamic = "force-dynamic";

const acceptTransferSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, acceptTransferSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await acceptOwnershipTransfer(getMerchantDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      actorSessionPublicId: authRes.auth.sessionPublicId,
      rawToken: parsed.data.token,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
