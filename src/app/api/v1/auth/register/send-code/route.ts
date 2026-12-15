import { z } from "zod";
import { getIdentityDeps, requestRegistrationEmailCode } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  handleAuthRouteError,
  parseJsonBody,
} from "../../_lib";

export const dynamic = "force-dynamic";

const sendCodeSchema = z.object({
  email: z.string().min(1, "请输入邮箱地址").max(254),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, sendCodeSchema);
  if ("response" in parsed) return parsed.response;

  const meta = extractRequestMeta(request);

  try {
    const outcome = await requestRegistrationEmailCode(getIdentityDeps(), {
      email: parsed.data.email,
      remoteIp: meta.remoteIp,
    });
    return jsonNoStore(outcome, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
