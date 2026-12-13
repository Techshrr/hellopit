import { NextResponse } from "next/server";
import {
  getIdentityDeps,
  startGitHubOAuthFlow,
  type AuthenticatedContext,
  type GitHubOAuthIntent,
} from "@/modules/identity";
import { getEnv } from "@/shared/env";
import {
  isSessionCookieSecure,
  NO_STORE_HEADERS,
} from "@/shared/security";
import {
  handleAuthRouteError,
  OAUTH_FLOW_COOKIE_NAME,
  requireVerifiedMember,
} from "../../_lib";

export const dynamic = "force-dynamic";

function parseIntent(raw: string | null): GitHubOAuthIntent {
  if (raw === "bind" || raw === "reauth") {
    return raw;
  }
  return "login";
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const intent = parseIntent(searchParams.get("intent"));
    let currentSession: AuthenticatedContext | null = null;

    if (intent === "bind" || intent === "reauth") {
      const authRes = await requireVerifiedMember(request);
      if ("response" in authRes) return authRes.response;
      currentSession = authRes.auth;
    }

    const env = getEnv();
    const redirectUri = `${env.APP_URL.replace(/\/+$/, "")}/api/v1/auth/github/callback`;
    const flow = await startGitHubOAuthFlow(getIdentityDeps(), {
      intent,
      currentSession,
      redirectUri,
    });

    const response = NextResponse.redirect(flow.authorizeUrl, {
      status: 302,
      headers: NO_STORE_HEADERS,
    });

    response.cookies.set(OAUTH_FLOW_COOKIE_NAME, flow.flowSecret, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
      secure: isSessionCookieSecure(),
    });

    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
