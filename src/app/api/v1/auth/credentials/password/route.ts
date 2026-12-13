import { z } from "zod";
import {
  getIdentityDeps,
  setAccountPassword,
  unbindPasswordCredential,
} from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  parseJsonBody,
  requireVerifiedMember,
} from "../../_lib";

export const dynamic = "force-dynamic";

const setPasswordSchema = z.object({
  newPassword: z.string().min(1, "请输入新密码"),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, setPasswordSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await setAccountPassword(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
      newPassword: parsed.data.newPassword,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}

export async function DELETE(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  try {
    const result = await unbindPasswordCredential(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
