import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getMerchantVerificationDeps,
  withdrawMerchantVerification,
} from "@/modules/merchant";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

const withdrawSchema = z.object({
  reason: z.string().trim().min(2).max(500).default("商家 Owner 主动退出"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, withdrawSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await withdrawMerchantVerification(
      getMerchantVerificationDeps(),
      {
        merchantPublicIdOrSlug: decodeURIComponent(publicId),
        actorAccountId: authRes.auth.accountId,
        reason: parsed.data.reason ?? "商家 Owner 主动退出",
      }
    );
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
