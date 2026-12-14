export { MerchantError } from "./errors";
export const MERCHANT_OPERATING_STATUSES = [
  "verified",
  "expired",
  "withdrawn",
  "suspended",
] as const;
export type MerchantOperatingStatus = (typeof MERCHANT_OPERATING_STATUSES)[number];
export type BusinessMerchantRole = "owner" | "trade_manager" | "editor";
