import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { ensureEmailDispatchRegistered } from "@/app/_lib/email-dispatch-bootstrap";
import {
  getIdentityDeps,
  IdentityError,
  resolveViewerAccess,
  type AuthenticatedContext,
} from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";
import { getEnv } from "@/shared/env";
import {
  clearSessionCookie,
  jsonNoStore,
  NO_STORE_HEADERS,
  parseCookieHeader,
  verifyCsrfOrResponse,
} from "@/shared/security";

ensureEmailDispatchRegistered();

export const OAUTH_FLOW_COOKIE_NAME = "hellopit_oauth_flow";
export const OAUTH_PENDING_COOKIE_NAME = "hellopit_oauth_pending";

export function extractRequestMeta(request: Request): {
  remoteIp: string;
  userAgent: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return {
    remoteIp: realIp || forwarded || "127.0.0.1",
    userAgent: request.headers.get("user-agent"),
  };
}

export function readSessionTokenFromRequest(request: Request): string | null {
  const env = getEnv();
  return parseCookieHeader(request.headers.get("cookie"), env.AUTH_COOKIE_NAME);
}

export async function requireAuthenticatedSession(
  request: Request
): Promise<{ auth: AuthenticatedContext } | { response: NextResponse }> {
  const rawToken = readSessionTokenFromRequest(request);
  const access = await resolveViewerAccess(getIdentityDeps(), rawToken);
  if (access.state === "anonymous") {
    const res = jsonNoStore(
      { error: { code: "UNAUTHORIZED", message: "请先登录后再操作" } },
      { status: 401 }
    );
    if (rawToken) {
      clearSessionCookie(res);
    }
    return { response: res };
  }
  return { auth: access.auth };
}

/**
 * 正式 Member 守卫：未登录返回 401，未验证邮箱返回 403 EMAIL_NOT_VERIFIED，
 * 原邮箱域名已被移出中央白名单时返回 403 EMAIL_DOMAIN_NOT_ALLOWED（仅明确标注自救恢复的端点豁免以允许换绑）。
 */
export async function requireVerifiedMember(
  request: Request,
  options: { allowDisallowedEmailDomainForRecovery?: boolean } = {}
): Promise<{ auth: AuthenticatedContext } | { response: NextResponse }> {
  const rawToken = readSessionTokenFromRequest(request);
  const access = await resolveViewerAccess(getIdentityDeps(), rawToken);
  if (access.state === "anonymous") {
    const res = jsonNoStore(
      { error: { code: "UNAUTHORIZED", message: "请先登录后再操作" } },
      { status: 401 }
    );
    if (rawToken) {
      clearSessionCookie(res);
    }
    return { response: res };
  }

  if (access.state === "unverified") {
    return {
      response: jsonNoStore(
        {
          error: {
            code: "EMAIL_NOT_VERIFIED",
            message: zhCN.errors.emailNotVerified,
          },
        },
        { status: 403 }
      ),
    };
  }

  if (
    !options.allowDisallowedEmailDomainForRecovery &&
    access.auth.user.emailDomainAllowed === false
  ) {
    return {
      response: jsonNoStore(
        {
          error: {
            code: "EMAIL_DOMAIN_NOT_ALLOWED",
            message: "您当前绑定的邮箱域名已不在允许使用范围，请前往设置换绑受支持的新邮箱",
          },
        },
        { status: 403 }
      ),
    };
  }

  return { auth: access.auth };
}

export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>
): Promise<{ data: T } | { response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      response: jsonNoStore(
        { error: { code: "INVALID_JSON", message: "请求体不是有效的 JSON" } },
        { status: 400 }
      ),
    };
  }

  try {
    return { data: schema.parse(raw) };
  } catch (err) {
    if (err instanceof ZodError) {
      return {
        response: jsonNoStore(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: err.issues[0]?.message ?? "请求参数校验失败",
            },
          },
          { status: 400 }
        ),
      };
    }
    throw err;
  }
}

export function enforceCsrf(
  request: Request,
  options?: { requireJsonContentType?: boolean }
): NextResponse | null {
  return verifyCsrfOrResponse(request, options);
}

export function handleAuthRouteError(error: unknown): NextResponse {
  if (error instanceof IdentityError) {
    return jsonNoStore(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: error.status }
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "服务器内部错误，请稍后重试",
      },
    },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
