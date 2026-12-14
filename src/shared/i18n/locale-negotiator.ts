import {
  DEFAULT_LOCALE,
  resolveLocaleOrDefault,
  type LanguageCode,
} from "./format";

export const LOCALE_COOKIE_NAME = "hellopit_locale";
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export function parseStrictSupportedLocale(raw: unknown): LanguageCode | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === "zh-CN") {
    return "zh-CN";
  }
  if (trimmed === "en") {
    return "en";
  }
  return null;
}

/**
 * 语言协商优先级（ADR-0008）：
 * 1. 已登录已激活用户的账户持久化语言偏好（accountLocale）；
 * 2. 用户主动选择并保存的语言 Cookie（cookieLocale）；
 * 3. 无以上设置时默认展示简体中文 `zh-CN`。
 * 浏览器 `Accept-Language` 绝不参与自动覆写，仅可用于建议提示。
 */
export function negotiateRequestLocale(input: {
  accountLocale?: string | null;
  cookieLocale?: string | null;
}): LanguageCode {
  const fromAccount = parseStrictSupportedLocale(input.accountLocale);
  if (fromAccount) {
    return fromAccount;
  }
  const fromCookie = parseStrictSupportedLocale(input.cookieLocale);
  if (fromCookie) {
    return fromCookie;
  }
  return DEFAULT_LOCALE;
}

/**
 * 根据请求头 `Accept-Language` 仅计算切换建议（绝不自动覆盖默认 `zh-CN` 或已保存偏好）。
 */
export function detectSuggestedLocaleFromAcceptLanguage(
  acceptLanguageHeader: string | null | undefined,
  currentEffectiveLocale: LanguageCode
): LanguageCode | null {
  if (!acceptLanguageHeader || currentEffectiveLocale !== DEFAULT_LOCALE) {
    return null;
  }
  const primary = acceptLanguageHeader.split(",")[0]?.trim().toLowerCase() ?? "";
  if (primary.startsWith("en")) {
    return "en";
  }
  return null;
}

/**
 * 构造公共页面语言变体缓存隔离头（防止 en 与 zh-CN 公共缓存串号）。
 */
export function buildPublicLocaleVaryHeader(existingVary?: string | null): string {
  const parts = new Set(
    (existingVary ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  parts.add("Cookie");
  return Array.from(parts).join(", ");
}

export function buildLocaleCookieAttributes(secure: boolean): string {
  const parts = [
    `${LOCALE_COOKIE_NAME}=`,
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}`,
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function normalizeCookieLocaleForClient(raw?: string | null): LanguageCode {
  return resolveLocaleOrDefault(raw);
}
