import { enforceCsrf, requireVerifiedMember } from "@/app/api/v1/auth/_lib";

import { getEngagementDeps, performDailyCheckin } from "@/modules/engagement";

import { jsonNoStore } from "@/shared/security";

import { handleEngagementRouteError } from "../_lib";


export const dynamic = "force-dynamic";


export async function POST(request: Request) {

  const csrfError = enforceCsrf(request, { requireJsonContentType: false });

  if (csrfError) return csrfError;



  const authResult = await requireVerifiedMember(request);

  if ("response" in authResult) return authResult.response;



  try {

    const result = await performDailyCheckin(getEngagementDeps(), {

      accountId: authResult.auth.accountId,

    });

    return jsonNoStore(result, { status: 200 });

  } catch (error) {

    return handleEngagementRouteError(error);

  }

}
