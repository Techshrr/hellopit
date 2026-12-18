import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  adminGetEditableConfigs,
  adminUpdateSystemConfig,
  getModerationDb,
} from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../_lib";

export const dynamic = "force-dynamic";

const updateConfigSchema = z.object({
  key: z.string().trim().min(1).max(120),
  value: z.unknown(),
  reason: z.string().trim().max(500).optional(),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const configs = await adminGetEditableConfigs(getModerationDb(), guard.actor);
    return jsonNoStore({ configs }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export async function PUT(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, updateConfigSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const config = await adminUpdateSystemConfig(getModerationDb(), guard.actor, {
      key: parsed.data.key,
      value: parsed.data.value,
      reason: parsed.data.reason,
    });
    return jsonNoStore({ config }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export { PUT as PATCH };
