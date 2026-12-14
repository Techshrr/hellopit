import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import { markNotificationsRead } from "@/modules/notification";

import { getDb } from "@/shared/db";

import { jsonNoStore } from "@/shared/security";


export const dynamic = "force-dynamic";


const markReadSchema = z.object({

  all: z.boolean().optional(),

  publicIds: z.array(z.string().min(1).max(32)).max(100).optional(),

});



export async function POST(request: Request) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const authResult = await requireVerifiedMember(request);

  if ("response" in authResult) return authResult.response;



  const parsed = await parseJsonBody(request, markReadSchema);

  if ("response" in parsed) return parsed.response;



  const result = await markNotificationsRead(getDb(), authResult.auth.accountId, {

    all: parsed.data.all,

    publicIds: parsed.data.publicIds,

  });



  return jsonNoStore(result, { status: 200 });

}
