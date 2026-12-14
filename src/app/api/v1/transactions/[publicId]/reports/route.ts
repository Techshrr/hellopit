import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { handleModerationRouteError } from "@/app/api/v1/moderation/_lib";
import {
  createTransactionReport,
  getModerationDb,
  TRANSACTION_REPORT_CATEGORIES,
} from "@/modules/moderation";
import { getEnv } from "@/shared/env";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const transactionReportSchema = z.object({
  category: z.enum(TRANSACTION_REPORT_CATEGORIES),
  reason: z.string().trim().min(5, "举报详细说明至少需要 5 个字符").max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, transactionReportSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const report = await createTransactionReport(getModerationDb(), {
      reporterAccountId: authRes.auth.accountId,
      transactionPublicId: decodeURIComponent(publicId),
      category: parsed.data.category,
      reason: parsed.data.reason,
      appUrl: getEnv().APP_URL,
    });
    return jsonNoStore({ ok: true, report }, { status: 201 });
  } catch (error) {
    return handleModerationRouteError(error);
  }
}
