import { z } from "zod";

import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";

import { adminBanAccountPermanently, getModerationDb } from "@/modules/moderation";

import { getRedis } from "@/shared/redis";

import { jsonNoStore } from "@/shared/security";

import { handleAdminRouteError, requireVerifiedAdmin } from "../../../_lib";


export const dynamic = "force-dynamic";


const banAccountSchema = z.object({

  reason: z.string().trim().min(2).max(500),

});



export async function POST(

  request: Request,

  context: { params: Promise<{ publicId: string }> }

) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const guard = await requireVerifiedAdmin(request);

  if ("response" in guard) return guard.response;



  const parsed = await parseJsonBody(request, banAccountSchema);

  if ("response" in parsed) return parsed.response;



  const { publicId } = await context.params;



  try {

    const result = await adminBanAccountPermanently(

      { db: getModerationDb(), redis: getRedis() },

      guard.actor,

      {

        targetIdentifier: decodeURIComponent(publicId),

        reason: parsed.data.reason,

      }

    );

    return jsonNoStore(result, { status: 200 });

  } catch (error) {

    return handleAdminRouteError(error);

  }

}
