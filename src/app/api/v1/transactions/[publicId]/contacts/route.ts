import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import {
  discloseTransactionContact,
  getMarketplaceDeps,
  TRADE_CONTACT_CHANNELS,
} from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const discloseSchema = z.object({
  channelType: z.enum(TRADE_CONTACT_CHANNELS),
  contactValue: z.string().trim().min(2).max(300),
  note: z.string().trim().max(300).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, discloseSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const transaction = await discloseTransactionContact(getMarketplaceDeps(), {
      transactionPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      channelType: parsed.data.channelType,
      contactValue: parsed.data.contactValue,
      note: parsed.data.note,
    });
    return jsonNoStore({ ok: true, transaction }, { status: 201 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "披露单笔交易联系方式失败");
  }
}
