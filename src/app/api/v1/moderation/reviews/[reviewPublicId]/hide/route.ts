import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { handleModerationRouteError } from "@/app/api/v1/moderation/_lib";
import { getModerationDb, moderateHideTradeReview } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const hideReviewSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ reviewPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, hideReviewSchema);
  if ("response" in parsed) return parsed.response;

  const { reviewPublicId } = await context.params;
  try {
    const result = await moderateHideTradeReview(
      getModerationDb(),
      {
        accountId: authRes.auth.accountId,
        role: authRes.auth.user.role,
      },
      {
        reviewPublicId: decodeURIComponent(reviewPublicId),
        reason: parsed.data.reason,
      }
    );
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleModerationRouteError(error);
  }
}
