import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import {
  getLegalPrivacyDeps,
  listMyPrivacyRequests,
  PRIVACY_REQUEST_TYPES,
  submitAuthenticatedPrivacyRequest,
} from "@/modules/legal";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const createRequestSchema = z.object({
  requestType: z.enum(PRIVACY_REQUEST_TYPES),
  countryCode: z.string().trim().max(2).nullable().optional(),
  details: z.string().max(4000).optional(),
});

export async function GET(request: Request) {
  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  try {
    const requests = await listMyPrivacyRequests(getDb(), authRes.auth.accountId);
    return jsonNoStore({ requests }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  // 允许因邮箱域名被移出白名单而处于受控恢复会话的用户发起隐私访问/导出/删除请求
  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, createRequestSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const reqItem = await submitAuthenticatedPrivacyRequest(getLegalPrivacyDeps(), {
      accountId: authRes.auth.accountId,
      requestType: parsed.data.requestType,
      countryCode: parsed.data.countryCode ?? null,
      details: parsed.data.details,
      locale: authRes.auth.user.locale,
    });
    return jsonNoStore({ ok: true, request: reqItem }, { status: 201 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
