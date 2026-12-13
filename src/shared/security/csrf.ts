import { NextResponse } from "next/server";
import { getEnv } from "../env";
import { NO_STORE_HEADERS } from "./headers";

export interface CsrfCheckOptions {
  allowedOrigin?: string;
  requireJsonContentType?: boolean;
}

export type CsrfCheckResult =
  | { ok: true }
  | { ok: false; status: 403 | 415; code: string; message: string };

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function extractOrigin(headerValue: string | null): string | null {
  if (!headerValue) {
    return null;
  }
  try {
    return new URL(headerValue).origin;
  } catch {
    return null;
  }
}

/**
 * 校验状态变更请求的 Origin/Referer 同源性与 Content-Type，防范 CSRF 与跨站表单提交。
 */
export function verifyCsrfRequest(
  request: Request,
  options: CsrfCheckOptions = {}
): CsrfCheckResult {
  const method = request.method.toUpperCase();
  if (!UNSAFE_METHODS.has(method)) {
    return {
      ok: false,
      status: 403,
      code: "METHOD_NOT_ALLOWED_FOR_MUTATION",
      message: "状态变更接口禁止使用安全 HTTP 方法",
    };
  }

  const requireJson = options.requireJsonContentType ?? true;
  if (requireJson) {
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.startsWith("application/json")) {
      return {
        ok: false,
        status: 415,
        code: "INVALID_CONTENT_TYPE",
        message: "请求必须使用 application/json 格式",
      };
    }
  }

  const expectedOrigin = new URL(options.allowedOrigin ?? getEnv().APP_URL).origin;
  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");

  if (originHeader !== null) {
    const requestOrigin = extractOrigin(originHeader);
    if (!requestOrigin || requestOrigin !== expectedOrigin) {
      return {
        ok: false,
        status: 403,
        code: "CSRF_ORIGIN_MISMATCH",
        message: "跨站请求来源校验未通过",
      };
    }
    return { ok: true };
  }

  if (refererHeader !== null) {
    const refererOrigin = extractOrigin(refererHeader);
    if (!refererOrigin || refererOrigin !== expectedOrigin) {
      return {
        ok: false,
        status: 403,
        code: "CSRF_REFERER_MISMATCH",
        message: "跨站请求来源校验未通过",
      };
    }
    return { ok: true };
  }

  return {
    ok: false,
    status: 403,
    code: "CSRF_MISSING_ORIGIN",
    message: "缺少同源校验头，请求被拒绝",
  };
}

export function verifyCsrfOrResponse(
  request: Request,
  options?: CsrfCheckOptions
): NextResponse | null {
  const result = verifyCsrfRequest(request, options);
  if (result.ok) {
    return null;
  }
  return NextResponse.json(
    {
      error: {
        code: result.code,
        message: result.message,
      },
    },
    {
      status: result.status,
      headers: NO_STORE_HEADERS,
    }
  );
}
