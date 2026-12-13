import {
  getIdentityDeps,
  listActiveSessions,
  revokeOtherSessions,
} from "@/modules/identity";
import { clearSessionCookie, jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  requireAuthenticatedSession,
} from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const authRes = await requireAuthenticatedSession(request);
    if ("response" in authRes) return authRes.response;

    const sessions = await listActiveSessions(
      getIdentityDeps(),
      authRes.auth.accountId,
      authRes.auth.tokenHash
    );

    return jsonNoStore({
      user: authRes.auth.user,
      sessions,
    });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}

export async function DELETE(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  try {
    const authRes = await requireAuthenticatedSession(request);
    if ("response" in authRes) return authRes.response;

    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope") === "others" ? "others" : "all";

    const revokedCount = await revokeOtherSessions(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      exceptTokenHash: scope === "others" ? authRes.auth.tokenHash : undefined,
    });

    const response = jsonNoStore({ revokedCount, scope });
    if (scope === "all") {
      clearSessionCookie(response);
    }
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
