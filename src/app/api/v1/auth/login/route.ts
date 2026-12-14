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

const loginSchema = z
  .object({
    email: z.string().max(254).optional(),
    identifier: z.string().max(254).optional(),
    password: z.string().min(1, "请输入密码").max(128),
  })
  .refine((v) => Boolean((v.identifier ?? v.email)?.trim()), {
    message: "请输入邮箱地址或管理员用户名",
  });

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, loginSchema);
  if ("response" in parsed) return parsed.response;

  const meta = extractRequestMeta(request);
  const loginIdentifier = (parsed.data.identifier ?? parsed.data.email ?? "").trim();

  try {
    const result = await loginWithPassword(getIdentityDeps(), {
      email: loginIdentifier,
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
