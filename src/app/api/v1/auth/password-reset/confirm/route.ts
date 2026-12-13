import { z } from "zod";
import { confirmPasswordReset, getIdentityDeps } from "@/modules/identity";
import { clearSessionCookie, jsonNoStore } from "@/shared/security";
import { enforceCsrf, handleAuthRouteError, parseJsonBody } from "../../_lib";

export const dynamic = "force-dynamic";

const confirmResetSchema = z.object({
  token: z.string().min(1, "缺少重置令牌"),
  newPassword: z.string().min(1, "请输入新密码"),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, confirmResetSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await confirmPasswordReset(getIdentityDeps(), parsed.data);
    const response = jsonNoStore(
      {
        ok: true,
        revokedSessions: result.revokedSessions,
      },
      { status: 200 }
    );
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
