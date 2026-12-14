import { enforceCsrf } from "@/app/api/v1/auth/_lib";

import { adminRevokeInviteCode, getModerationDb } from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleAdminRouteError, requireVerifiedAdmin } from "../../../_lib";


export const dynamic = "force-dynamic";


export async function DELETE(

  request: Request,

  context: { params: Promise<{ publicId: string }> }

) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const guard = await requireVerifiedAdmin(request);

  if ("response" in guard) return guard.response;



  const { publicId } = await context.params;

  const { searchParams } = new URL(request.url);

  const reason = searchParams.get("reason")?.trim() || undefined;



  try {

    const revoked = await adminRevokeInviteCode(getModerationDb(), guard.actor, {

      publicId: decodeURIComponent(publicId),

      reason,

    });

    return jsonNoStore({ revoked }, { status: 200 });

  } catch (error) {

    return handleAdminRouteError(error);

  }

}
