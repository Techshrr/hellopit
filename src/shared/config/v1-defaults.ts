import { z } from "zod";

export const TRADE_CURRENCIES = ["CNY", "USD", "HKD", "EUR", "JPY"] as const;
export type TradeCurrency = (typeof TRADE_CURRENCIES)[number];

export const TRADE_KINDS = ["sell", "buy", "service", "deal"] as const;
export type TradeKind = (typeof TRADE_KINDS)[number];

export const TRADE_STATUSES = [
  "Active",
  "Completed",
  "Closed",
  "Expired",
  "Disputed",
] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const CONTACT_VISIBILITIES = ["member", "tl1"] as const;
export type ContactVisibility = (typeof CONTACT_VISIBILITIES)[number];

export const V1_DEFAULT_CONFIG = {
  publicIdFormat: "base36-12",
  publicIdLength: 12,
  usernameMinLength: 3,
  usernameMaxLength: 20,
  usernamePattern: "^[A-Za-z0-9_]{3,20}$",
  usernameChangeCooldownDays: 180,
  editWindowMinutes: 10,
  appendMaxCount: 10,
  appendMaxLength: 2000,
  tradeAutoExpireDays: 30,
  tradeSupportedCurrencies: TRADE_CURRENCIES,
  tradeAllowNegotiable: true,
} as const;

export const v1DefaultConfigSchema = z.object({
  publicIdFormat: z.literal("base36-12"),
  publicIdLength: z.number().int().min(8).max(32),
  usernameMinLength: z.number().int().min(1),
  usernameMaxLength: z.number().int().max(64),
  usernamePattern: z.string().min(1),
  usernameChangeCooldownDays: z.number().int().nonnegative(),
  editWindowMinutes: z.number().int().positive(),
  appendMaxCount: z.number().int().positive(),
  appendMaxLength: z.number().int().positive(),
  tradeAutoExpireDays: z.number().int().positive(),
  tradeSupportedCurrencies: z.array(z.enum(TRADE_CURRENCIES)).min(1).max(20),
  tradeAllowNegotiable: z.boolean(),
});

export type V1DefaultConfig = z.infer<typeof v1DefaultConfigSchema>;

export function getValidatedV1Defaults(): V1DefaultConfig {
  return v1DefaultConfigSchema.parse({
    ...V1_DEFAULT_CONFIG,
    tradeSupportedCurrencies: [...V1_DEFAULT_CONFIG.tradeSupportedCurrencies],
  });
}

// 预留给后续阶段动态配置表（具体 TL0-TL7 阈值与 Credit 分值不在 T01 硬编码）
export interface ConfigurableParamStore {
  get<T>(key: string): Promise<T | null>;
}
