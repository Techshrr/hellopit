import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleMarketplaceRouteError } from "@/app/api/v1/trade-intents/_lib";
import {
  listMyTradeTransactions,
  TRADE_TRANSACTION_STATUSES,
  type TradeTransactionStatus,
} from "@/modules/marketplace";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { searchParams } = new URL(request.url);
  const rawStatus = searchParams.get("status");
  const status =
    rawStatus && (TRADE_TRANSACTION_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as TradeTransactionStatus)
      : undefined;

  try {
    const items = await listMyTradeTransactions(getDb(), authRes.auth.accountId, { status });
    return jsonNoStore({ items }, { status: 200 });
  } catch (error) {
    return handleMarketplaceRouteError(error, "获取交易记录列表失败");
  }
}
