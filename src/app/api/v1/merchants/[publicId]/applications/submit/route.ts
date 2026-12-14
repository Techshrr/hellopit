import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getMerchantVerificationDeps,
  submitMerchantApplication,
} from "@/modules/merchant";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../../_lib";

export const dynamic = "force-dynamic";

const submitSchema = z.object({
  summaryNote: z.string().max(2000).optional(),
  jurisdictionCountryCode: z.string().trim().max(2).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, submitSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  const ipCountryHint =
    request.headers.get("cf-ipcountry") ?? request.headers.get("x-country-code");

  try {
    const application = await submitMerchantApplication(
      getMerchantVerificationDeps(),
      {
        merchantPublicIdOrSlug: decodeURIComponent(publicId),
        actorAccountId: authRes.auth.accountId,
        summaryNote: parsed.data.summaryNote,
        jurisdictionCountryCode: parsed.data.jurisdictionCountryCode ?? null,
        auxiliaryIpCountryCode: ipCountryHint,
      }
    );
    return jsonNoStore({ ok: true, application }, { status: 201 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
