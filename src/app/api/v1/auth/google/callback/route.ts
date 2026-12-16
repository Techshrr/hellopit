import { NextResponse } from "next/server";
import {
  getIdentityDeps,
  getSessionContext,
  handleGoogleOAuthCallback,
} from "@/modules/identity";
import { getEnv } from "@/shared/env";
import {
  isSessionCookieSecure,
  NO_STORE_HEADERS,
  parseCookieHeader,
  setSessionCookie,
} from "@/shared/security";
import {
  extractRequestMeta,
  handleAuthRouteError,
  OAUTH_FLOW_COOKIE_NAME,
  OAUTH_PENDING_COOKIE_NAME,
  readSessionTokenFromRequest,
} from "../../_lib";

export const dynamic = "force-dynamic";

function clearOAuthFlowCookie(response: NextResponse): void {
  response.cookies.set(OAUTH_FLOW_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isSessionCookieSecure(),
  });
}

function clearOAuthPendingCookie(response: NextResponse): void {
  response.cookies.set(OAUTH_PENDING_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isSessionCookieSecure(),
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code") ?? "";
  const state = searchParams.get("state") ?? "";
  const flowSecret =
    parseCookieHeader(request.headers.get("cookie"), OAUTH_FLOW_COOKIE_NAME) ?? "";

  const deps = getIdentityDeps();
  const rawSessionToken = readSessionTokenFromRequest(request);
  const currentSession = rawSessionToken
    ? await getSessionContext(deps, rawSessionToken)
    : null;

  const meta = extractRequestMeta(request);
  const env = getEnv();
  const baseUrl = env.APP_URL.replace(/\/+$/, "");

  try {
    const outcome = await handleGoogleOAuthCallback(deps, {
      state,
      code,
      flowSecret,
      currentSession,
      remoteIp: meta.remoteIp,
      userAgent: meta.userAgent,
    });

    if (outcome.intent === "pending_signup") {
      const response = NextResponse.redirect(`${baseUrl}/oauth/consent`, {
        status: 302,
        headers: NO_STORE_HEADERS,
      });
      clearOAuthFlowCookie(response);
      response.cookies.set(OAUTH_PENDING_COOKIE_NAME, outcome.pendingToken, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 600,
        secure: isSessionCookieSecure(),
      });
      return response;
    }

    let targetPath = "/";
    if (outcome.intent === "login") {
      targetPath = outcome.user.emailVerified ? "/" : "/verify-email";
    } else if (outcome.intent === "bind" || outcome.intent === "reauth") {
      targetPath = "/settings/connections";
    }

    const response = NextResponse.redirect(`${baseUrl}${targetPath}`, {
      status: 302,
      headers: NO_STORE_HEADERS,
    });
    clearOAuthFlowCookie(response);
    clearOAuthPendingCookie(response);

    if (outcome.intent === "login") {
      setSessionCookie(response, outcome.rawToken, outcome.expiresAt);
    }

    return response;
  } catch (error) {
    const errRes = handleAuthRouteError(error);
    clearOAuthFlowCookie(errRes);
    return errRes;
  }
}
