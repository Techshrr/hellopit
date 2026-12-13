import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { getModerationDb, resolveReport } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleModerationRouteError } from "../../_lib";

const resolveSchema = z.object({
  resolutionStatus: z.enum(["resolved", "dismissed"]),
  note: z.string().trim().min(1).max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, resolveSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const updated = await resolveReport(
      getModerationDb(),
      {
        accountId: authRes.auth.accountId,
        role: authRes.auth.user.role,
      },
      {
        reportPublicId: decodeURIComponent(publicId),
        resolutionStatus: parsed.data.resolutionStatus,
        note: parsed.data.note,
      }
    );
    return jsonNoStore({ report: updated }, { status: 200 });
  } catch (error) {
    return handleModerationRouteError(error);
  }
}
