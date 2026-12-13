import { z } from "zod";
import { getIdentityDeps, verifyEmailWithToken } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import { enforceCsrf, handleAuthRouteError, parseJsonBody } from "../_lib";

export const dynamic = "force-dynamic";

const verifySchema = z.object({
  token: z.string().min(1, "缺少邮箱验证令牌"),
});

// 仅允许 POST 提交激活邮箱，防止邮件安全网关预抓取 GET 链接提前消耗一次性 Token
export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, verifySchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await verifyEmailWithToken(getIdentityDeps(), parsed.data);
    return jsonNoStore({ ok: true, user: result.user }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
