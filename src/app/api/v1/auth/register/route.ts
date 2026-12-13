import { z } from "zod";
import { getIdentityDeps, registerWithEmail } from "@/modules/identity";
import { jsonNoStore, setSessionCookie } from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  handleAuthRouteError,
  parseJsonBody,
} from "../_lib";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  email: z.string().min(1, "请输入邮箱地址"),
  username: z.string().min(1, "请输入用户名"),
  password: z.string().min(1, "请输入密码"),
  turnstileToken: z.string().min(1, "请完成人机验证"),
  inviteCode: z.string().trim().max(64).optional(),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, registerSchema);
  if ("response" in parsed) return parsed.response;

  const meta = extractRequestMeta(request);

  try {
    const result = await registerWithEmail(getIdentityDeps(), {
      ...parsed.data,
      remoteIp: meta.remoteIp,
      userAgent: meta.userAgent,
    });

    const response = jsonNoStore(
      {
        user: result.user,
        sessionPublicId: result.sessionPublicId,
      },
      { status: 201 }
    );
    setSessionCookie(response, result.rawToken, result.expiresAt);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
