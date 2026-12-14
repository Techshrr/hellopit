import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import {

  getEngagementDeps,

  listIgnoredTopics,

  toggleIgnoreTopic,

} from "@/modules/engagement";

import { jsonNoStore } from "@/shared/security";

import { handleEngagementRouteError } from "../_lib";


export const dynamic = "force-dynamic";


const topicRefSchema = z.object({

  topicPublicId: z.string().trim().min(1).max(32),

});



export async function GET(request: Request) {

  const authResult = await requireVerifiedMember(request);

  if ("response" in authResult) return authResult.response;



  const url = new URL(request.url);

  const rawLimit = Number(url.searchParams.get("limit"));

  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : 50;



  try {

    const items = await listIgnoredTopics(

      getEngagementDeps().db,

      authResult.auth.accountId,

      limit

    );

    return jsonNoStore({ items }, { status: 200 });

  } catch (error) {

    return handleEngagementRouteError(error);

  }

}



export async function POST(request: Request) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const authResult = await requireVerifiedMember(request);

  if ("response" in authResult) return authResult.response;



  const parsed = await parseJsonBody(request, topicRefSchema);

  if ("response" in parsed) return parsed.response;



  try {

    const result = await toggleIgnoreTopic(getEngagementDeps().db, {

      accountId: authResult.auth.accountId,

      topicPublicId: parsed.data.topicPublicId,

    });

    return jsonNoStore(result, { status: 200 });

  } catch (error) {

    return handleEngagementRouteError(error);

  }

}
