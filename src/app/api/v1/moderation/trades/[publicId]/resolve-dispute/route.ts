import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import {

  getModerationDb,

  moderateResolveTradeDispute,

} from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleModerationRouteError } from "../../../_lib";


export const dynamic = "force-dynamic";


const resolveDisputeSchema = z.object({

  restoreStatus: z.enum(["Active", "Completed", "Closed", "Expired"]),

  reason: z.string().trim().min(1).max(500),

});



export async function POST(

  request: Request,

  context: { params: Promise<{ publicId: string }> }

) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const authRes = await requireVerifiedMember(request);

  if ("response" in authRes) return authRes.response;



  const parsed = await parseJsonBody(request, resolveDisputeSchema);

  if ("response" in parsed) return parsed.response;



  const { publicId } = await context.params;



  try {

    const transition = await moderateResolveTradeDispute(

      getModerationDb(),

      {

        accountId: authRes.auth.accountId,

        role: authRes.auth.user.role,

      },

      {

        topicPublicId: decodeURIComponent(publicId),

        restoreStatus: parsed.data.restoreStatus,

        reason: parsed.data.reason,

      }

    );

    return jsonNoStore({ ok: true, transition }, { status: 200 });

  } catch (error) {

    return handleModerationRouteError(error);

  }

}
