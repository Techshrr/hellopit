import { z } from "zod";
import { getIdentityDeps, reauthenticateWithPassword } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  parseJsonBody,
  requireVerifiedMember,
} from "../_lib";

export const dynamic = "force-dynamic";

const reauthSchema = z.object({
  currentPassword: z.string().min(1, "请输入当前密码"),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, reauthSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await reauthenticateWithPassword(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
      currentPassword: parsed.data.currentPassword,
    });
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
