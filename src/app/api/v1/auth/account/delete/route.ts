import { deleteAccount, getIdentityDeps } from "@/modules/identity";
import { clearSessionCookie, jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  requireVerifiedMember,
} from "../../_lib";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  try {
    const result = await deleteAccount(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
    });
    const response = jsonNoStore(result, { status: 200 });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
