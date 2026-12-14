import { jsonNoStore } from "@/shared/security";
import { handleAuthRouteError, requireVerifiedMember } from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const authRes = await requireVerifiedMember(request, {
      allowDisallowedEmailDomainForRecovery: true,
    });
    if ("response" in authRes) return authRes.response;

    return jsonNoStore({ user: authRes.auth.user }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
