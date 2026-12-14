import { z } from "zod";

import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";

import { adminUpdateTab, getModerationDb } from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleAdminRouteError, requireVerifiedAdmin } from "../../../_lib";


export const dynamic = "force-dynamic";


const updateTabSchema = z.object({

  name: z.string().trim().min(1).max(40).optional(),

  description: z.string().trim().max(300).optional(),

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



  const parsed = await parseJsonBody(request, updateTabSchema);

  if ("response" in parsed) return parsed.response;



  const { slug } = await context.params;



  try {

    const tab = await adminUpdateTab(

      getModerationDb(),

      guard.actor,

      decodeURIComponent(slug),

      parsed.data

    );

    return jsonNoStore({ tab }, { status: 200 });

  } catch (error) {

    return handleAdminRouteError(error);

  }

}
