import { z } from "zod";
import {
  getIdentityDeps,
  registerWithEmail,
  resolveAccountIdByPublicId,
} from "@/modules/identity";
import { recordRegistrationLegalAcceptances } from "@/modules/legal";
import { getDb } from "@/shared/db";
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
  emailVerificationCode: z.string().trim().max(16).optional(),
  acceptLegalConsent: z.boolean().optional(),
  acceptTermsOfService: z.boolean().optional(),
  acceptPrivacyPolicy: z.boolean().optional(),
  requireLegalConsent: z.boolean().optional(),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, registerSchema);
  if ("response" in parsed) return parsed.response;

  const {
    acceptLegalConsent,
    acceptTermsOfService,
    acceptPrivacyPolicy,
    requireLegalConsent: _requireLegalConsent,
    emailVerificationCode,
    ...coreInput
  } = parsed.data;
  void _requireLegalConsent;

  const isLegalConsentAccepted =
    (acceptTermsOfService === true && acceptPrivacyPolicy === true) ||
    (acceptLegalConsent === true &&
      acceptTermsOfService !== false &&
      acceptPrivacyPolicy !== false);

  if (!isLegalConsentAccepted) {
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

  const meta = extractRequestMeta(request);

  try {
    const result = await registerWithEmail(getIdentityDeps(), {
      ...coreInput,
      emailVerificationCode,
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
    setSessionCookie(response, result.rawToken, result.expiresAt);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
