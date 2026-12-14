import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getModerationDb,
  moderateApplyTransactionGovernance,
} from "@/modules/moderation";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import { jsonNoStore } from "@/shared/security";
import { handleModerationRouteError } from "../../../_lib";

export const dynamic = "force-dynamic";

const governanceSchema = z.object({
  action: z.enum(["freeze_topic_dispute", "suspend_merchant", "mute_party_account"]),
  reason: z.string().trim().min(3).max(500),
  targetAccountPublicId: z.string().trim().min(1).max(32).optional(),
  merchantPublicId: z.string().trim().min(1).max(32).optional(),
  durationHours: z.number().finite().min(0).max(24 * 365).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, governanceSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await moderateApplyTransactionGovernance(
      getModerationDb(),
      {
        accountId: authRes.auth.accountId,
        role: authRes.auth.user.role,
      },
      {
        transactionPublicId: decodeURIComponent(publicId),
        action: parsed.data.action,
        reason: parsed.data.reason,
        targetAccountPublicId: parsed.data.targetAccountPublicId,
        merchantPublicId: parsed.data.merchantPublicId,
        durationHours: parsed.data.durationHours,
        redis: getRedis(),
        appUrl: getEnv().APP_URL,
      }
    );
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleModerationRouteError(error);
  }
}
