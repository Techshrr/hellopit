import { z } from "zod";

import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";

import { adminCreateInviteCode, getModerationDb } from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleAdminRouteError, requireVerifiedAdmin } from "../../_lib";


export const dynamic = "force-dynamic";


const createInviteSchema = z.object({

  note: z.string().trim().max(160).optional(),

  expiresInHours: z.number().positive().max(24 * 365).nullable().optional(),

  reason: z.string().trim().max(500).optional(),

});



export async function POST(request: Request) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const guard = await requireVerifiedAdmin(request);

  if ("response" in guard) return guard.response;



  const parsed = await parseJsonBody(request, createInviteSchema);

  if ("response" in parsed) return parsed.response;



  try {

    const invite = await adminCreateInviteCode(

      getModerationDb(),

      guard.actor,

      parsed.data

    );

    return jsonNoStore({ invite }, { status: 201 });

  } catch (error) {

    return handleAdminRouteError(error);

  }

}
