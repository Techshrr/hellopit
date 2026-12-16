import { z } from "zod";
import {
  cancelPendingGitHubOAuthSignup,
  completePendingGitHubOAuthSignup,
  getIdentityDeps,
  resolveAccountIdByPublicId,
} from "@/modules/identity";
import { recordRegistrationLegalAcceptances } from "@/modules/legal";
import { getDb } from "@/shared/db";
import {
  isSessionCookieSecure,
  jsonNoStore,
  parseCookieHeader,
  setSessionCookie,
} from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  handleAuthRouteError,
  OAUTH_PENDING_COOKIE_NAME,
  parseJsonBody,
} from "../../_lib";

export const dynamic = "force-dynamic";

const completeSignupSchema = z.object({
  acceptLegalConsent: z.boolean().optional(),
  acceptTermsOfService: z.boolean().optional(),
  acceptPrivacyPolicy: z.boolean().optional(),
});

function clearPendingCookie(response: ReturnType<typeof jsonNoStore>): void {
  response.cookies.set(OAUTH_PENDING_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isSessionCookieSecure(),
  });
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, completeSignupSchema);
  if ("response" in parsed) return parsed.response;

  const { acceptLegalConsent, acceptTermsOfService, acceptPrivacyPolicy } = parsed.data;
  const accepted =
    (acceptTermsOfService === true && acceptPrivacyPolicy === true) ||
    (acceptLegalConsent === true &&
      acceptTermsOfService !== false &&
      acceptPrivacyPolicy !== false);

  if (!accepted) {
    return jsonNoStore(
      {
        error: {
          code: "LEGAL_CONSENT_REQUIRED",
          message: "请先阅读并勾选同意服务条款、可接受使用政策、隐私政策与 Cookie 政策",
        },
      },
      { status: 400 }
    );
  }

  const pendingToken =
    parseCookieHeader(request.headers.get("cookie"), OAUTH_PENDING_COOKIE_NAME) ?? "";
  if (!pendingToken) {
    return jsonNoStore(
      {
        error: {
          code: "OAUTH_PENDING_INVALID",
          message: "第三方注册确认会话不存在或已过期，请返回登录页重新授权",
        },
      },
      { status: 400 }
    );
  }

  const meta = extractRequestMeta(request);

  try {
    const result = await completePendingGitHubOAuthSignup(getIdentityDeps(), {
      pendingToken,
      legalConsentAccepted: true,
      remoteIp: meta.remoteIp,
      userAgent: meta.userAgent,
    });

    const db = getDb();
    const accountId = await resolveAccountIdByPublicId(db, result.user.publicId);
    if (accountId) {
      await recordRegistrationLegalAcceptances(db, {
        accountId,
        ipAddress: meta.remoteIp,
        userAgent: meta.userAgent,
      });
    }

    const response = jsonNoStore(
      {
        user: result.user,
        sessionPublicId: result.sessionPublicId,
      },
      { status: 201 }
    );
    clearPendingCookie(response);
    setSessionCookie(response, result.rawToken, result.expiresAt);
    return response;
  } catch (error) {
    const errRes = handleAuthRouteError(error);
    if (errRes.status !== 400 || errRes.headers.get("content-type") === null) {
      clearPendingCookie(errRes);
    }
    return errRes;
  }
}

export async function DELETE(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const pendingToken =
    parseCookieHeader(request.headers.get("cookie"), OAUTH_PENDING_COOKIE_NAME) ?? "";
  if (pendingToken) {
    await cancelPendingGitHubOAuthSignup(getIdentityDeps(), pendingToken).catch(() => undefined);
  }

  const response = jsonNoStore({ ok: true }, { status: 200 });
  clearPendingCookie(response);
  return response;
}
