import type Redis from "ioredis";
import {
  privateMerchantChannel,
  privateUserChannel,
  publishRealtimeEvent,
  type RealtimeEventKind,
} from "@/shared/realtime";
import type { TradePartyRef } from "./self-trade-guard";

export function tradePartyToChannel(party: TradePartyRef): string {
  return party.partyType === "merchant"
    ? privateMerchantChannel(party.partyId)
    : privateUserChannel(party.partyId);
}

/**
 * 仅向交易双方的正式主频道（个人账号或非 Editor 商家授权频道）发布交易类实时事件，
 * 避免对商业信息无权的 Editor 成员收到任何交易变更。
 */
export async function publishTradeRealtimeEvent(
  parties: TradePartyRef[],
  kind: RealtimeEventKind,
  payload: Record<string, unknown>,
  redisClient?: Redis | null
): Promise<void> {
  const channels = parties.map(tradePartyToChannel);
  await publishRealtimeEvent(channels, kind, "trade", payload, redisClient);
}
