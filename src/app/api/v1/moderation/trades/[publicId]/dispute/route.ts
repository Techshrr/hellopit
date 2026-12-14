import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import {

  getModerationDb,

  moderateFreezeTradeDispute,

} from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleModerationRouteError } from "../../../_lib";


export const dynamic = "force-dynamic";


const disputeSchema = z.object({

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



  const parsed = await parseJsonBody(request, disputeSchema);

  if ("response" in parsed) return parsed.response;



  const { publicId } = await context.params;



  try {

    const transition = await moderateFreezeTradeDispute(

      getModerationDb(),

      {

        accountId: authRes.auth.accountId,

        role: authRes.auth.user.role,

      },

      {

        topicPublicId: decodeURIComponent(publicId),

        reason: parsed.data.reason,

      }

    );

    return jsonNoStore({ ok: true, transition }, { status: 200 });

  } catch (error) {

    return handleModerationRouteError(error);

  }

}
