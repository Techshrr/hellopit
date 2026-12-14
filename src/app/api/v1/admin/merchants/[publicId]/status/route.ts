import { z } from "zod";
import { requireVerifiedAdminReauthenticated } from "@/app/api/v1/admin/_lib";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleMerchantRouteError } from "@/app/api/v1/merchants/_lib";
import {
  adminSetMerchantOperatingStatus,
  getMerchantVerificationDeps,
} from "@/modules/merchant";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const statusSchema = z.object({
  nextStatus: z.enum(["verified", "expired", "withdrawn", "suspended"]),
  reason: z.string().trim().min(3).max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdminReauthenticated(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, statusSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await adminSetMerchantOperatingStatus(
      getMerchantVerificationDeps(),
      {
        merchantPublicIdOrSlug: decodeURIComponent(publicId),
        adminAccountId: guard.actor.accountId,
        nextStatus: parsed.data.nextStatus,
        reason: parsed.data.reason,
      }
    );

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: `merchant_status_${parsed.data.nextStatus}`,
      targetType: "merchant",
      targetPublicId: result.merchantPublicId,
      beforeState: JSON.stringify({ operatingStatus: result.fromStatus }),
      afterState: JSON.stringify({ operatingStatus: result.toStatus }),
      reason: parsed.data.reason,
    });

    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
