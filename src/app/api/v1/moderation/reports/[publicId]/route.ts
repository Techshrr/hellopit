import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getModerationDb,
  resolveReport,
  updateReportProgressForModeration,
} from "@/modules/moderation";
import { getEnv } from "@/shared/env";
import { jsonNoStore } from "@/shared/security";
import { handleModerationRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

const updateOrResolveSchema = z.union([
  z.object({
    action: z.enum(["under_review", "needs_info"]),
    internalNote: z.string().trim().min(1).max(500),
    publicPrompt: z.string().trim().max(300).optional(),
  }),
  z.object({
    resolutionStatus: z.enum(["resolved", "dismissed"]),
    note: z.string().trim().min(1).max(500),
    publicSummary: z.string().trim().max(300).optional(),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, updateOrResolveSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  const decodedPublicId = decodeURIComponent(publicId);
  const actor = {
    accountId: authRes.auth.accountId,
    role: authRes.auth.user.role,
  };

  try {
    if ("action" in parsed.data) {
      const updated = await updateReportProgressForModeration(
        getModerationDb(),
        actor,
        {
          reportPublicId: decodedPublicId,
          action: parsed.data.action,
          internalNote: parsed.data.internalNote,
          publicPromptOrSummary: parsed.data.publicPrompt,
          appUrl: getEnv().APP_URL,
        }
      );
      return jsonNoStore({ report: updated }, { status: 200 });
    }

    const updated = await resolveReport(
      getModerationDb(),
      actor,
      {
        reportPublicId: decodedPublicId,
        resolutionStatus: parsed.data.resolutionStatus,
        note: parsed.data.note,
        publicSummary: parsed.data.publicSummary,
        appUrl: getEnv().APP_URL,
      }
    );
    return jsonNoStore({ report: updated }, { status: 200 });
  } catch (error) {
    return handleModerationRouteError(error);
  }
}
