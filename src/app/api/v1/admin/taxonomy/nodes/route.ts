import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  adminCreateNode,
  adminListTaxonomy,
  getModerationDb,
} from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../../_lib";

export const dynamic = "force-dynamic";

const createNodeSchema = z.object({
  tabSlug: z.string().trim().min(1).max(40),
  slug: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(50),
  description: z.string().trim().max(300).optional(),
  isTradeEnabled: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const taxonomy = await adminListTaxonomy(getModerationDb(), guard.actor);
    return jsonNoStore({ nodes: taxonomy.nodes }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, createNodeSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const node = await adminCreateNode(getModerationDb(), guard.actor, parsed.data);
    return jsonNoStore({ node }, { status: 201 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}
