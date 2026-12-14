import { z } from "zod";
import { getIdentityDeps, requestEmailChange } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  handleAuthRouteError,
  parseJsonBody,
  requireVerifiedMember,
} from "../../_lib";

export const dynamic = "force-dynamic";

const emailChangeReqSchema = z.object({
  newEmail: z.string().min(1, "请输入新邮箱地址"),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, emailChangeReqSchema);
  if ("response" in parsed) return parsed.response;

  const meta = extractRequestMeta(request);

  try {
    const result = await requestEmailChange(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
      newEmail: parsed.data.newEmail,
      remoteIp: meta.remoteIp,
    });
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
