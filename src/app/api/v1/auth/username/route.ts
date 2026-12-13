import { z } from "zod";
import { changeUsername, getIdentityDeps } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  parseJsonBody,
  requireVerifiedMember,
} from "../_lib";

export const dynamic = "force-dynamic";

const usernameSchema = z.object({
  newUsername: z.string().min(1, "请输入新用户名"),
});

export async function PATCH(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, usernameSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await changeUsername(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      newUsername: parsed.data.newUsername,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
