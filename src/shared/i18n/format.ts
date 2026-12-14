export const SUPPORTED_LOCALES = ["zh-CN", "en"] as const;
export type LanguageCode = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: LanguageCode = "zh-CN";

const ISO_4217_REGEX = /^[A-Z]{3}$/;
const SUPPORTED_ISO_4217_CURRENCIES: ReadonlySet<string> | null =
  typeof Intl.supportedValuesOf === "function"
    ? new Set(Intl.supportedValuesOf("currency").map((code) => code.toUpperCase()))
    : null;
const DECIMAL_AMOUNT_REGEX = /^\d+(?:\.\d{1,8})?$/;

/**
 * 规范化站点语言：仅允许 `zh-CN` 与 `en`，所有未知/缺失语言统一回退至简体中文 `zh-CN`。
 */
export function resolveLocaleOrDefault(raw?: string | null): LanguageCode {
  if (!raw) {
    return DEFAULT_LOCALE;
  }
  const normalized = raw.trim();
  if (normalized === "en" || normalized.toLowerCase() === "en-us") {
    return "en";
  }
  return DEFAULT_LOCALE;
}

/**
 * 校验 IANA Time Zone 标识（基于运行时 Intl API，不硬编码城市子集）。
 */
export function isValidIanaTimeZone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function formatDateTimeInZone(
  input: Date | string | number,
  options: {
    locale?: string | null;
    timeZone?: string | null;
    includeSeconds?: boolean;
  } = {}
): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid date input for formatting");
  }
  const locale = resolveLocaleOrDefault(options.locale);
  const timeZone =
    options.timeZone && isValidIanaTimeZone(options.timeZone)
      ? options.timeZone.trim()
      : "UTC";

  return new Intl.DateTimeFormat(locale, {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(options.includeSeconds ? { second: "2-digit" } : {}),
    hour12: false,
  }).format(date);
}

/**
 * 校验 ISO 4217 三位字母货币代码（格式规范，不替产品硬编码白名单）。
 */
export function isValidIso4217Currency(raw: string): boolean {
  const trimmed = raw.trim().toUpperCase();
  if (!ISO_4217_REGEX.test(trimmed)) {
    return false;
  }
  if (SUPPORTED_ISO_4217_CURRENCIES) {
    return SUPPORTED_ISO_4217_CURRENCIES.has(trimmed);
  }
  try {
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: trimmed,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 校验并规范化非负精确十进制金额字符串（最多 8 位小数，适配 numeric(20, 8)）。
 */
export function parseExactDecimalAmount(raw: string): string {
  const trimmed = raw.trim();
  if (!DECIMAL_AMOUNT_REGEX.test(trimmed)) {
    throw new Error(`Invalid exact decimal amount: ${raw}`);
  }
  const [intPartRaw, fracPartRaw] = trimmed.split(".");
  const intPart = intPartRaw!.replace(/^0+(?=\d)/, "");
  if (intPart.length > 12) {
    throw new Error("Decimal integer part exceeds numeric(20, 8) limit");
  }
  if (!fracPartRaw) {
    return intPart;
  }
  const trimmedFrac = fracPartRaw.replace(/0+$/, "");
  return trimmedFrac.length > 0 ? `${intPart}.${trimmedFrac}` : intPart;
}

export function formatCurrencyAmount(
  amount: string,
  currency: string,
  locale?: string | null
): string {
  const normalizedAmount = parseExactDecimalAmount(amount);
  const normalizedCurrency = currency.trim().toUpperCase();
  if (!isValidIso4217Currency(normalizedCurrency)) {
    throw new Error(`Invalid ISO 4217 currency code: ${currency}`);
  }
  const effectiveLocale = resolveLocaleOrDefault(locale);
  const numericValue = Number(normalizedAmount);
  if (!Number.isFinite(numericValue) || normalizedAmount.length > 15) {
    return `${normalizedCurrency} ${normalizedAmount}`;
  }
  return new Intl.NumberFormat(effectiveLocale, {
    style: "currency",
    currency: normalizedCurrency,
    minimumFractionDigits: normalizedAmount.includes(".")
      ? Math.min(8, normalizedAmount.split(".")[1]!.length)
      : 0,
    maximumFractionDigits: 8,
  }).format(numericValue);
}
