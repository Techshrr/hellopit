import { getIdentityDeps, revokeSingleSession } from "@/modules/identity";
import { clearSessionCookie, jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  requireAuthenticatedSession,
} from "../../_lib";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  try {
    const authRes = await requireAuthenticatedSession(request);
    if ("response" in authRes) return authRes.response;

    const { id } = await context.params;
    const revoked = await revokeSingleSession(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: id,
    });

    if (!revoked) {
      return jsonNoStore(
        { error: { code: "SESSION_NOT_FOUND", message: "目标会话不存在或已失效" } },
        { status: 404 }
      );
    }

    const response = jsonNoStore({ ok: true, revokedSessionPublicId: id });
    if (id === authRes.auth.sessionPublicId) {
      clearSessionCookie(response);
    }
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
