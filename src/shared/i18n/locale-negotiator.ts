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
 * V2 正式版第一阶段界面统一使用简体中文（zh-CN）：
 * 即使历史 Cookie 或请求头包含其他语言标识，页面界面语言始终固定返回 `zh-CN`，
 * 仅保留时区、地区代码与货币格式化扩展能力。
 */
export function negotiateRequestLocale(input?: {
  accountLocale?: string | null;
  cookieLocale?: string | null;
}): LanguageCode {
  void input;
  return DEFAULT_LOCALE;
}

/**
 * 第一阶段不向用户提示或建议切换非简体中文界面。
 */
export function detectSuggestedLocaleFromAcceptLanguage(
  acceptLanguageHeader: string | null | undefined,
  currentEffectiveLocale: LanguageCode
): LanguageCode | null {
  void acceptLanguageHeader;
  void currentEffectiveLocale;
  return null;
}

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
  void raw;
  return resolveLocaleOrDefault(DEFAULT_LOCALE);
}
