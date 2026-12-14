export { MarketplaceError } from "./errors";
export const TRADE_INTENT_STATUSES = [
  "Pending",
  "Accepted",
  "Declined",
  "Withdrawn",
  "Expired",
  "ClosedByTopic",
] as const;
export const TRADE_TRANSACTION_STATUSES = [
  "InProgress",
  "CompletionPending",
  "Completed",
  "Cancelled",
  "Expired",
] as const;
export type TradeIntentStatus = (typeof TRADE_INTENT_STATUSES)[number];
export type TradeTransactionStatus = (typeof TRADE_TRANSACTION_STATUSES)[number];
