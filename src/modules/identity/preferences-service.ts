import { and, eq, isNull } from "drizzle-orm";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import {
  isValidIanaTimeZone,
  parseStrictSupportedLocale,
  resolveLocaleOrDefault,
  type LanguageCode,
} from "@/shared/i18n";
import { IdentityError } from "./errors";
import { accounts } from "./schema";

const ISO_COUNTRY_CODE_REGEX = /^[A-Z]{2}$/;

export interface AccountPreferences {
  locale: LanguageCode;
  timeZone: string;
  residenceCountryCode: string | null;
}

export interface UpdateAccountPreferencesInput {
  locale?: string;
  timeZone?: string;
  residenceCountryCode?: string | null;
}

export async function getAccountPreferences(
  db: Database,
  accountId: number
): Promise<AccountPreferences> {
  const rows = await db
    .select({
      locale: accounts.locale,
      timeZone: accounts.timeZone,
      residenceCountryCode: accounts.residenceCountryCode,
    })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
  }

  return {
    locale: resolveLocaleOrDefault(row.locale),
    timeZone: isValidIanaTimeZone(row.timeZone) ? row.timeZone : "UTC",
    residenceCountryCode: row.residenceCountryCode ?? null,
  };
}

export async function updateAccountPreferences(
  deps: { db: Database; clock?: Clock },
  accountId: number,
  input: UpdateAccountPreferencesInput
): Promise<AccountPreferences> {
  const updates: {
    locale?: LanguageCode;
    timeZone?: string;
    residenceCountryCode?: string | null;
    updatedAt: Date;
  } = {
    updatedAt: (deps.clock ?? systemClock).now(),
  };

  if (input.locale !== undefined) {
    const parsedLocale = parseStrictSupportedLocale(input.locale);
    if (!parsedLocale) {
      throw new IdentityError(
        "INVALID_LOCALE",
        400,
        "不支持的语言选项，当前仅支持 zh-CN 与 en"
      );
    }
    updates.locale = parsedLocale;
  }

  if (input.timeZone !== undefined) {
    const tz = input.timeZone.trim();
    if (!isValidIanaTimeZone(tz)) {
      throw new IdentityError(
        "INVALID_TIME_ZONE",
        400,
        "无效的 IANA 时区标识，请填写如 UTC、Asia/Shanghai 或 Asia/Hong_Kong"
      );
    }
    updates.timeZone = tz;
  }

  if (input.residenceCountryCode !== undefined) {
    if (input.residenceCountryCode === null || input.residenceCountryCode.trim() === "") {
      updates.residenceCountryCode = null;
    } else {
      const code = input.residenceCountryCode.trim().toUpperCase();
      if (!ISO_COUNTRY_CODE_REGEX.test(code)) {
        throw new IdentityError(
          "INVALID_COUNTRY_CODE",
          400,
          "国家/地区代码需为两位 ISO 3166-1 大写字母（如 CN、HK、US）"
        );
      }
      updates.residenceCountryCode = code;
    }
  }

  const updated = await deps.db
    .update(accounts)
    .set(updates)
    .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
    .returning({
      locale: accounts.locale,
      timeZone: accounts.timeZone,
      residenceCountryCode: accounts.residenceCountryCode,
    });

  const row = updated[0];
  if (!row) {
    throw new IdentityError("ACCOUNT_NOT_FOUND", 404, "对应账户不存在或已注销");
  }

  return {
    locale: resolveLocaleOrDefault(row.locale),
    timeZone: row.timeZone,
    residenceCountryCode: row.residenceCountryCode ?? null,
  };
}

export interface NotificationAccountContact {
  accountId: number;
  publicId: string;
  username: string;
  email: string | null;
  emailVerified: boolean;
  locale: LanguageCode;
  timeZone: string;
}

/**
 * 供 `notification` 通过公开边界只读获取收件人邮箱及语言偏好（遵守 11 模块边界）。
 */
export async function getAccountEmailContactForNotification(
  db: Database,
  accountId: number
): Promise<NotificationAccountContact | null> {
  const rows = await db
    .select({
      id: accounts.id,
      publicId: accounts.publicId,
      username: accounts.username,
      email: accounts.email,
      emailVerifiedAt: accounts.emailVerifiedAt,
      locale: accounts.locale,
      timeZone: accounts.timeZone,
      status: accounts.status,
    })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), isNull(accounts.deletedAt)))
    .limit(1);

  const row = rows[0];
  if (!row || row.status === "deleted" || row.status === "banned") {
    return null;
  }

  return {
    accountId: row.id,
    publicId: row.publicId,
    username: row.username,
    email: row.email ?? null,
    emailVerified: row.emailVerifiedAt !== null,
    locale: resolveLocaleOrDefault(row.locale),
    timeZone: isValidIanaTimeZone(row.timeZone) ? row.timeZone : "UTC",
  };
}

export async function resolveAccountIdByPublicId(
  db: Database,
  publicId: string
): Promise<number | null> {
  const rows = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.publicId, publicId.trim()), isNull(accounts.deletedAt)))
    .limit(1);
  return rows[0]?.id ?? null;
}
