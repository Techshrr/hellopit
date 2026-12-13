import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  adminGetRegistrationOverview,
  adminSetRegistrationMode,
  getModerationDb,
} from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../_lib";

export const dynamic = "force-dynamic";

const setRegistrationModeSchema = z.object({
  mode: z.enum(["open", "invite_only"]),
  reason: z.string().trim().max(500).optional(),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const overview = await adminGetRegistrationOverview(getModerationDb(), guard.actor);
    return jsonNoStore(overview, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export async function PUT(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, setRegistrationModeSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const updated = await adminSetRegistrationMode(
      getModerationDb(),
      guard.actor,
      parsed.data
    );
    return jsonNoStore(updated, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}
