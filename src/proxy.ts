import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/shared/env";
import { buildPublicLocaleVaryHeader } from "@/shared/i18n";

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const existingVary = response.headers.get("vary");
  response.headers.set("Vary", buildPublicLocaleVaryHeader(existingVary));

  // 已携带登录会话 Cookie 时强制禁止公共缓存（防止个人状态漏入 CDN/反代）
  const env = getEnv();
  if (request.cookies.has(env.AUTH_COOKIE_NAME)) {
    response.headers.set("Cache-Control", "private, no-store");
  }

  return response;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
