import { cookies, headers } from "next/headers";
import { cache } from "react";
import {
  getIdentityDeps,
  resolveViewerAccess,
  type PublicSessionUser,
  type ViewerAccess,
} from "@/modules/identity";
import { getEnv } from "@/shared/env";
import {
  detectSuggestedLocaleFromAcceptLanguage,
  LOCALE_COOKIE_NAME,
  negotiateRequestLocale,
  type LanguageCode,
} from "@/shared/i18n";

export const getServerViewerAccess = cache(async (): Promise<ViewerAccess> => {
  const cookieStore = await cookies();
  const env = getEnv();
  const rawToken = cookieStore.get(env.AUTH_COOKIE_NAME)?.value;
  return resolveViewerAccess(getIdentityDeps(), rawToken);
});

/**
 * 公开页面使用的登录态解析：仅当用户已完成邮箱验证（verified）时返回公开视图身份，
 * 未验证账户严格按匿名访客降级（返回 null），禁止暴露私有数据。
 */
export async function getVerifiedPublicViewer(): Promise<PublicSessionUser | null> {
  const access = await getServerViewerAccess();
  if (access.state !== "verified") {
    return null;
  }
  return access.auth.user;
}

/**
 * 协商当前请求的无前缀站点语言（单次请求内复用 cache，绝不被 Accept-Language 覆写）：
 * 1. 已验证登录用户的 accounts.locale；
 * 2. 主动保存的 hellopit_locale Cookie；
 * 3. 默认简体中文 zh-CN。
 */
export const getServerLocale = cache(async (): Promise<LanguageCode> => {
  try {
    const [cookieStore, access] = await Promise.all([
      cookies(),
      getServerViewerAccess(),
    ]);
    const accountLocale =
      access.state === "verified" ? access.auth.user.locale : null;
    const cookieLocale = cookieStore.get(LOCALE_COOKIE_NAME)?.value ?? null;
    return negotiateRequestLocale({ accountLocale, cookieLocale });
  } catch {
    return "zh-CN";
  }
});

export async function getServerAcceptLanguageSuggestion(
  effectiveLocale: LanguageCode
): Promise<LanguageCode | null> {
  try {
    const headerStore = await headers();
    return detectSuggestedLocaleFromAcceptLanguage(
      headerStore.get("accept-language"),
      effectiveLocale
    );
  } catch {
    return null;
  }
}
