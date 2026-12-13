import { z } from "zod";
import { getIdentityDeps, loginWithPassword } from "@/modules/identity";
import { jsonNoStore, setSessionCookie } from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  handleAuthRouteError,
  parseJsonBody,
} from "../_lib";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  email: z.string().min(1, "请输入邮箱地址"),
  password: z.string().min(1, "请输入密码"),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, loginSchema);
  if ("response" in parsed) return parsed.response;

  const meta = extractRequestMeta(request);

  try {
    const result = await loginWithPassword(getIdentityDeps(), {
      email: parsed.data.email,
      password: parsed.data.password,
      remoteIp: meta.remoteIp,
      userAgent: meta.userAgent,
    });

    const response = jsonNoStore(
      {
        user: result.user,
        sessionPublicId: result.sessionPublicId,
      },
      { status: 200 }
    );
    setSessionCookie(response, result.rawToken, result.expiresAt);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
