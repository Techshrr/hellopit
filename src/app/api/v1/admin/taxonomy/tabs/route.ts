import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  adminCreateTab,
  adminListTaxonomy,
  getModerationDb,
} from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../../_lib";

export const dynamic = "force-dynamic";

const createTabSchema = z.object({
  slug: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(300).optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const taxonomy = await adminListTaxonomy(getModerationDb(), guard.actor);
    return jsonNoStore({ tabs: taxonomy.tabs }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, createTabSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const tab = await adminCreateTab(getModerationDb(), guard.actor, parsed.data);
    return jsonNoStore({ tab }, { status: 201 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}
