import type { NextResponse } from "next/server";
import { getEnv } from "../env";
import {
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  LOCALE_COOKIE_NAME,
  type LanguageCode,
} from "../i18n";

export function parseCookieHeader(
  cookieHeader: string | null | undefined,
  cookieName: string
): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    if (name !== cookieName) continue;
    const rawValue = trimmed.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }

  return null;
}

export function isSessionCookieSecure(): boolean {
  const env = getEnv();
  if (env.AUTH_COOKIE_SECURE !== undefined) {
    return env.AUTH_COOKIE_SECURE;
  }
  return env.APP_URL.startsWith("https://");
}

export function setSessionCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date
): void {
  const env = getEnv();
  response.cookies.set(env.AUTH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    secure: isSessionCookieSecure(),
  });
}

export function clearSessionCookie(response: NextResponse): void {
  const env = getEnv();
  response.cookies.set(env.AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isSessionCookieSecure(),
  });
}

export function setLocaleCookie(
  response: NextResponse,
  locale: LanguageCode
): void {
  response.cookies.set(LOCALE_COOKIE_NAME, locale, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    secure: isSessionCookieSecure(),
  });
}
