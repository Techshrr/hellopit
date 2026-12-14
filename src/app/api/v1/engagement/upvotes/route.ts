import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import { getEngagementDeps, toggleUpvote } from "@/modules/engagement";

import { jsonNoStore } from "@/shared/security";

import { handleEngagementRouteError } from "../_lib";


export const dynamic = "force-dynamic";


const toggleUpvoteSchema = z.object({

  targetType: z.enum(["topic", "reply"]),

  targetPublicId: z.string().trim().min(1).max(32),

});



export async function POST(request: Request) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const authResult = await requireVerifiedMember(request);

  if ("response" in authResult) return authResult.response;



  const parsed = await parseJsonBody(request, toggleUpvoteSchema);

  if ("response" in parsed) return parsed.response;



  try {

    const result = await toggleUpvote(getEngagementDeps(), {

      voterAccountId: authResult.auth.accountId,

      voterTrustLevel: authResult.auth.user.trustLevel,

      targetType: parsed.data.targetType,

      targetPublicId: parsed.data.targetPublicId,

    });

    return jsonNoStore(result, { status: 200 });

  } catch (error) {

    return handleEngagementRouteError(error);

  }

}
