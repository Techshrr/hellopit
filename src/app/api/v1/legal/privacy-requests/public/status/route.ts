import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import { lookupPublicPrivacyRequestByReceipt } from "@/modules/legal";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const lookupSchema = z.object({
  requestPublicId: z.string().trim().min(4).max(32),
  receiptCode: z.string().trim().min(16).max(200),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, lookupSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const reqView = await lookupPublicPrivacyRequestByReceipt(getDb(), parsed.data);
    return jsonNoStore({ request: reqView }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
