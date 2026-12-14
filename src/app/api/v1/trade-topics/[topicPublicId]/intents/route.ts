import { z } from "zod";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import {
  createTradeIntent,
  getMarketplaceDeps,
  listTopicTradeIntentsForViewer,
} from "@/modules/marketplace";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const createIntentSchema = z.object({
  requesterMerchantPublicId: z.string().trim().max(64).nullable().optional(),
  note: z.string().trim().max(1000).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ topicPublicId: string }> }
) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { topicPublicId } = await context.params;
  try {
    const items = await listTopicTradeIntentsForViewer(getDb(), {
      topicPublicId: decodeURIComponent(topicPublicId),
      accountId: authRes.auth.accountId,
    });
    return jsonNoStore({ items }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "查询交易意向失败");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ topicPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, createIntentSchema);
  if ("response" in parsed) return parsed.response;

  const { topicPublicId } = await context.params;
  try {
    const intent = await createTradeIntent(getMarketplaceDeps(), {
      topicPublicId: decodeURIComponent(topicPublicId),
      actorAccountId: authRes.auth.accountId,
      requesterMerchantPublicId: parsed.data.requesterMerchantPublicId ?? null,
      note: parsed.data.note,
    });
    return jsonNoStore({ ok: true, intent }, { status: 201 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "发起交易意向失败");
  }
}
