import { z } from "zod";
import { confirmEmailChange, getIdentityDeps } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import { enforceCsrf, handleAuthRouteError, parseJsonBody } from "../../_lib";

export const dynamic = "force-dynamic";

const confirmSchema = z.object({
  token: z.string().min(1, "缺少换绑验证令牌"),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, confirmSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await confirmEmailChange(getIdentityDeps(), parsed.data);
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
