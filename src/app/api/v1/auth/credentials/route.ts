import { getAccountCredentialsSummary, getIdentityDeps } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import { handleAuthRouteError, requireVerifiedMember } from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const authRes = await requireVerifiedMember(request);
    if ("response" in authRes) return authRes.response;

    const summary = await getAccountCredentialsSummary(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
    });
    return jsonNoStore(summary, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
