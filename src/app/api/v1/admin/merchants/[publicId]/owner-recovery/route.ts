import { z } from "zod";
import { requireVerifiedAdminReauthenticated } from "@/app/api/v1/admin/_lib";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleMerchantRouteError } from "@/app/api/v1/merchants/_lib";
import {
  adminRecoverLastMerchantOwner,
  getMerchantDeps,
} from "@/modules/merchant";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const recoverySchema = z.object({
  newOwnerAccountPublicId: z.string().trim().min(4).max(32),
  revokeLostOwnerAccountPublicId: z.string().trim().min(4).max(32).nullable().optional(),
  reason: z.string().trim().min(5).max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdminReauthenticated(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, recoverySchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await adminRecoverLastMerchantOwner(getMerchantDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      adminAccountId: guard.actor.accountId,
      newOwnerAccountPublicId: parsed.data.newOwnerAccountPublicId,
      revokeLostOwnerAccountPublicId:
        parsed.data.revokeLostOwnerAccountPublicId ?? null,
      reason: parsed.data.reason,
    });

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "merchant_owner_recovery",
      targetType: "merchant",
      targetPublicId: result.merchantPublicId,
      afterState: JSON.stringify({
        newOwnerAccountId: result.newOwnerAccountId,
        revokedOwnerAccountId: result.revokedOwnerAccountId,
      }),
      reason: parsed.data.reason,
    });

    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
