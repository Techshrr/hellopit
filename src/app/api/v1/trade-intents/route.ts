import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import {
  listMyTradeIntents,
  TRADE_INTENT_STATUSES,
  type TradeIntentStatus,
} from "@/modules/marketplace";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { handleMarketplaceRouteError } from "./_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { searchParams } = new URL(request.url);
  const rawScope = searchParams.get("scope");
  const scope: "all" | "sent" | "received" =
    rawScope === "sent" || rawScope === "received" ? rawScope : "all";

  const rawStatus = searchParams.get("status");
  const status =
    rawStatus && (TRADE_INTENT_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as TradeIntentStatus)
      : undefined;

  try {
    const items = await listMyTradeIntents(getDb(), authRes.auth.accountId, {
      scope,
      status,
    });
    return jsonNoStore({ items }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "获取交易意向列表失败");
  }
}
