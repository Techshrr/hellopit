import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import { getModerationDb, legalPurgeContent } from "@/modules/moderation";

import { getRedis } from "@/shared/redis";

import { jsonNoStore } from "@/shared/security";

import { handleModerationRouteError } from "../_lib";


export const dynamic = "force-dynamic";


const purgeSchema = z.object({

  targetType: z.enum(["topic", "reply"]),

  targetPublicId: z.string().trim().min(1).max(32),

  reasonCode: z.string().trim().min(1).max(64),

});



export async function POST(request: Request) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const authRes = await requireVerifiedMember(request);

  if ("response" in authRes) return authRes.response;



  const parsed = await parseJsonBody(request, purgeSchema);

  if ("response" in parsed) return parsed.response;



  try {

    const result = await legalPurgeContent(

      {

        db: getModerationDb(),

        redis: getRedis(),

      },

      {

        accountId: authRes.auth.accountId,

        role: authRes.auth.user.role,

      },

      parsed.data

    );

    return jsonNoStore({ ok: true, purge: result }, { status: 200 });

  } catch (error) {

    return handleModerationRouteError(error);

  }

}
