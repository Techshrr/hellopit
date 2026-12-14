import { z } from "zod";
import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import {
  adminUpdatePrivacyRequest,
  getLegalPrivacyDeps,
  PRIVACY_REQUEST_STATUSES,
} from "@/modules/legal";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  status: z.enum(PRIVACY_REQUEST_STATUSES),
  deliveryChannel: z
    .enum(["authenticated_session_download", "manual_compliance_delivery"])
    .optional(),
  resolutionSummary: z.string().max(2000).optional(),
  internalNotes: z.string().max(2000).optional(),
  reason: z.string().trim().min(2).max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, updateSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  const decodedPublicId = decodeURIComponent(publicId);

  try {
    const result = await adminUpdatePrivacyRequest(getLegalPrivacyDeps(), {
      requestPublicId: decodedPublicId,
      status: parsed.data.status,
      deliveryChannel: parsed.data.deliveryChannel,
      resolutionSummary: parsed.data.resolutionSummary,
      internalNotes: parsed.data.internalNotes,
    });

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: `privacy_request_${parsed.data.status}`,
      targetType: "privacy_request",
      targetPublicId: result.current.publicId,
      beforeState: JSON.stringify({ status: result.previousStatus }),
      afterState: JSON.stringify({
        status: result.current.status,
        deliveryChannel: result.current.deliveryChannel,
        erasureExecuted: result.erasureExecuted,
      }),
      reason: parsed.data.reason,
    });

    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
