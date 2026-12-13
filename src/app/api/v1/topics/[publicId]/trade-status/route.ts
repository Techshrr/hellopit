import { z } from "zod";
import {
  DiscussionError,
  TRADE_STATUSES,
  transitionTradeStatusByAuthor,
} from "@/modules/discussion";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "../../../auth/_lib";

const tradeStatusSchema = z.object({
  targetStatus: z.enum(TRADE_STATUSES),
  reason: z.string().trim().max(200).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, tradeStatusSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;

  try {
    const result = await transitionTradeStatusByAuthor(getDb(), {
      topicPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      targetStatus: parsed.data.targetStatus,
      reason: parsed.data.reason,
    });
    return jsonNoStore({ ok: true, transition: result }, { status: 200 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "切换交易状态失败" } },
      { status: 500 }
    );
  }
}
