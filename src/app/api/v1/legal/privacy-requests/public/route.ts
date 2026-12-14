import { z } from "zod";
import { ensureEmailDispatchRegistered } from "@/app/_lib/email-dispatch-bootstrap";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import {
  getLegalPrivacyDeps,
  PRIVACY_REQUEST_TYPES,
  submitPublicPrivacyRequest,
} from "@/modules/legal";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

ensureEmailDispatchRegistered();

const publicRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  requestType: z.enum(PRIVACY_REQUEST_TYPES),
  countryCode: z.string().trim().max(2).nullable().optional(),
  details: z.string().max(4000).optional(),
  locale: z.enum(["zh-CN", "en"]).optional(),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, publicRequestSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await submitPublicPrivacyRequest(getLegalPrivacyDeps(), {
      email: parsed.data.email,
      requestType: parsed.data.requestType,
      countryCode: parsed.data.countryCode ?? null,
      details: parsed.data.details,
      locale: parsed.data.locale ?? "zh-CN",
    });
    return jsonNoStore({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
