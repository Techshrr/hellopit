import { getIdentityDeps, logoutSession } from "@/modules/identity";
import { clearSessionCookie, jsonNoStore } from "@/shared/security";
import { enforceCsrf, handleAuthRouteError, readSessionTokenFromRequest } from "../_lib";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  try {
    const rawToken = readSessionTokenFromRequest(request);
    if (rawToken) {
      await logoutSession(getIdentityDeps(), rawToken);
    }

    const response = jsonNoStore({ ok: true }, { status: 200 });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
