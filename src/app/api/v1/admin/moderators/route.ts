import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  adminAssignModerator,
  adminListNodeModerators,
  getModerationDb,
} from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../_lib";

export const dynamic = "force-dynamic";

const assignModeratorSchema = z.object({
  targetIdentifier: z.string().trim().min(1).max(64),
  scope: z.enum(["global", "node"]),
  nodeSlug: z.string().trim().max(40).optional(),
  revoke: z.boolean().optional(),
  reason: z.string().trim().min(2).max(500),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const items = await adminListNodeModerators(getModerationDb(), guard.actor);
    return jsonNoStore({ items }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, assignModeratorSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await adminAssignModerator(getModerationDb(), guard.actor, parsed.data);
    return jsonNoStore({ result }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}
