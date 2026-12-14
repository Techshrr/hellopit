import { z } from "zod";
import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleMerchantRouteError } from "@/app/api/v1/merchants/_lib";
import {
  adminReviewMerchantApplication,
  getMerchantVerificationDeps,
} from "@/modules/merchant";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const decisionSchema = z.object({
  decision: z.enum(["under_review", "needs_information", "verified", "rejected"]),
  notes: z.string().trim().min(2).max(2000),
  allowReapply: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, decisionSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await adminReviewMerchantApplication(
      getMerchantVerificationDeps(),
      {
        applicationPublicId: decodeURIComponent(publicId),
        reviewerAccountId: guard.actor.accountId,
        decision: parsed.data.decision,
        notes: parsed.data.notes,
        allowReapply: parsed.data.allowReapply,
      }
    );

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: `merchant_app_${parsed.data.decision}`,
      targetType: "merchant_application",
      targetPublicId: result.applicationPublicId,
      afterState: JSON.stringify({
        status: result.status,
        operatingStatus: result.operatingStatus,
      }),
      reason: parsed.data.notes,
    });

    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
