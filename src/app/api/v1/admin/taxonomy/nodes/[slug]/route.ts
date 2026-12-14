import { z } from "zod";

import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";

import { adminUpdateNode, getModerationDb } from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleAdminRouteError, requireVerifiedAdmin } from "../../../_lib";


export const dynamic = "force-dynamic";


const updateNodeSchema = z.object({

  tabSlug: z.string().trim().min(1).max(40).optional(),

  name: z.string().trim().min(1).max(50).optional(),

  description: z.string().trim().max(300).optional(),

  isTradeEnabled: z.boolean().optional(),

  sortOrder: z.number().int().optional(),

  isActive: z.boolean().optional(),

  reason: z.string().trim().max(500).optional(),

});



export async function PATCH(

  request: Request,

  context: { params: Promise<{ slug: string }> }

) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const guard = await requireVerifiedAdmin(request);

  if ("response" in guard) return guard.response;



  const parsed = await parseJsonBody(request, updateNodeSchema);

  if ("response" in parsed) return parsed.response;



  const { slug } = await context.params;



  try {

    const node = await adminUpdateNode(

      getModerationDb(),

      guard.actor,

      decodeURIComponent(slug),

      parsed.data

    );

    return jsonNoStore({ node }, { status: 200 });

  } catch (error) {

    return handleAdminRouteError(error);

  }

}
