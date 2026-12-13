import { getIdentityDeps, unbindGitHubCredential } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  requireVerifiedMember,
} from "../../_lib";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  try {
    const result = await unbindGitHubCredential(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
