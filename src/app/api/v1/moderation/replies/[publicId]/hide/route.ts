import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import { getModerationDb, moderateHideReply } from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleModerationRouteError } from "../../../_lib";


export const dynamic = "force-dynamic";


const hideSchema = z.object({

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



  const parsed = await parseJsonBody(request, hideSchema);

  if ("response" in parsed) return parsed.response;



  const { publicId } = await context.params;



  try {

    const result = await moderateHideReply(

      getModerationDb(),

      {

        accountId: authRes.auth.accountId,

        role: authRes.auth.user.role,

      },

      {

        replyPublicId: decodeURIComponent(publicId),

        reason: parsed.data.reason,

      }

    );

    return jsonNoStore({ ok: true, ...result }, { status: 200 });

  } catch (error) {

    return handleModerationRouteError(error);

  }

}
