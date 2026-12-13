import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import { clearSessionCookie, jsonNoStore } from "@/shared/security";
import { handleAuthRouteError, readSessionTokenFromRequest } from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const rawToken = readSessionTokenFromRequest(request);
    const access = await resolveViewerAccess(getIdentityDeps(), rawToken);

    if (access.state === "anonymous") {
      const res = jsonNoStore(
        { error: { code: "UNAUTHORIZED", message: "请先登录" } },
        { status: 401 }
      );
      if (rawToken) {
        clearSessionCookie(res);
      }
      return res;
    }

    // 最小化返回验证状态，不暴露私有账户详情
    return jsonNoStore({
      verified: access.state === "verified",
      pendingVerification: access.state === "unverified",
    });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
