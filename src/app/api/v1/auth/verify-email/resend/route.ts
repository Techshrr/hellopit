import { getIdentityDeps, resendVerificationEmail } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  handleAuthRouteError,
  requireAuthenticatedSession,
} from "../../_lib";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  try {
    const authRes = await requireAuthenticatedSession(request);
    if ("response" in authRes) return authRes.response;

    const meta = extractRequestMeta(request);
    const result = await resendVerificationEmail(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      remoteIp: meta.remoteIp,
    });

    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
