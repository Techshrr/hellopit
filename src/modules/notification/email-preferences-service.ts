import crypto from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { getAccountEmailContactForNotification } from "@/modules/identity";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { generateOpaqueToken, hashSecretToken } from "@/shared/security";
import type { EmailCategory } from "./email-templates";
import {
  emailPreferences,
  emailSuppressions,
  emailUnsubscribeLogs,
  emailUnsubscribeTokens,
} from "./schema";

export const OPTIONAL_EMAIL_CATEGORIES = [
  "community_activity",
  "trade_updates",
  "product_updates",
] as const;

export type OptionalEmailCategory = (typeof OPTIONAL_EMAIL_CATEGORIES)[number];
export type UnsubscribeScope = OptionalEmailCategory | "all_optional";
export type UnsubscribeSource =
  | "web_confirm"
  | "one_click_rfc8058"
  | "preference_center";

export class NotificationError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "NotificationError";
  }
}

export interface EmailPreferencesView {
  communityActivityEnabled: boolean;
  tradeUpdatesEnabled: boolean;
  productUpdatesEnabled: boolean;
  mandatorySecurityEmailsEnabled: true;
  updatedAt: string;
}

export function hashEmailForNotification(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex");
}

export function maskEmailForNotification(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0) {
    return "***";
  }
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  if (local.length <= 2) {
    return `${local[0] ?? "*"}***@${domain}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function isOptionalEmailCategory(category: string): category is OptionalEmailCategory {
  return (
    category === "community_activity" ||
    category === "trade_updates" ||
    category === "product_updates"
  );
}

export function isCategoryEnabledInPrefs(
  prefs: Pick<
    EmailPreferencesView,
    "communityActivityEnabled" | "tradeUpdatesEnabled" | "productUpdatesEnabled"
  >,
  category: EmailCategory
): boolean {
  if (category === "mandatory") return true;
  if (category === "community_activity") return prefs.communityActivityEnabled;
  if (category === "trade_updates") return prefs.tradeUpdatesEnabled;
  if (category === "product_updates") return prefs.productUpdatesEnabled;
  return true;
}

export async function getOrCreateEmailPreferences(
  db: Database,
  accountId: number,
  clock: Clock = systemClock
): Promise<EmailPreferencesView> {
  const existing = await db
    .select()
    .from(emailPreferences)
    .where(eq(emailPreferences.accountId, accountId))
    .limit(1);

  if (existing[0]) {
    const row = existing[0];
    return {
      communityActivityEnabled: row.communityActivityEnabled,
      tradeUpdatesEnabled: row.tradeUpdatesEnabled,
      productUpdatesEnabled: row.productUpdatesEnabled,
      mandatorySecurityEmailsEnabled: true,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  const now = clock.now();
  await db
    .insert(emailPreferences)
    .values({
      accountId,
      communityActivityEnabled: true,
      tradeUpdatesEnabled: true,
      productUpdatesEnabled: false,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: emailPreferences.accountId });

  const created = await db
    .select()
    .from(emailPreferences)
    .where(eq(emailPreferences.accountId, accountId))
    .limit(1);

  const row = created[0]!;
  return {
    communityActivityEnabled: row.communityActivityEnabled,
    tradeUpdatesEnabled: row.tradeUpdatesEnabled,
    productUpdatesEnabled: row.productUpdatesEnabled,
    mandatorySecurityEmailsEnabled: true,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function updateEmailPreferences(
  deps: { db: Database; clock?: Clock },
  accountId: number,
  input: {
    communityActivityEnabled?: boolean;
    tradeUpdatesEnabled?: boolean;
    productUpdatesEnabled?: boolean;
    disableAllOptional?: boolean;
    mandatory?: boolean;
    categories?: string[];
  }
): Promise<EmailPreferencesView> {
  if (
    input.mandatory === false ||
    (Array.isArray(input.categories) && input.categories.includes("mandatory"))
  ) {
    throw new NotificationError(
      "MANDATORY_EMAIL_CANNOT_UNSUBSCRIBE",
      400,
      "必要账户安全、登录验证、合规变更及关键交易状态邮件属于平台必要服务通知，无法关闭"
    );
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const result = await deps.db.transaction(async (tx) => {
    await tx
      .insert(emailPreferences)
      .values({
        accountId,
        communityActivityEnabled: true,
        tradeUpdatesEnabled: true,
        productUpdatesEnabled: false,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: emailPreferences.accountId });

    const lockedRows = await tx
      .select()
      .from(emailPreferences)
      .where(eq(emailPreferences.accountId, accountId))
      .for("update")
      .limit(1);
    const current = lockedRows[0]!;

    const nextCommunity = input.disableAllOptional
      ? false
      : (input.communityActivityEnabled ?? current.communityActivityEnabled);
    const nextTrade = input.disableAllOptional
      ? false
      : (input.tradeUpdatesEnabled ?? current.tradeUpdatesEnabled);
    const nextProduct = input.disableAllOptional
      ? false
      : (input.productUpdatesEnabled ?? current.productUpdatesEnabled);

    const updated = await tx
      .update(emailPreferences)
      .set({
        communityActivityEnabled: nextCommunity,
        tradeUpdatesEnabled: nextTrade,
        productUpdatesEnabled: nextProduct,
        updatedAt: now,
      })
      .where(eq(emailPreferences.accountId, accountId))
      .returning();

    const contact = await getAccountEmailContactForNotification(deps.db, accountId).catch(
      () => null
    );
    const emailHash = contact?.email ? hashEmailForNotification(contact.email) : `acct:${accountId}`;

    const disabledCategories: UnsubscribeScope[] = [];
    if (input.disableAllOptional) {
      disabledCategories.push("all_optional");
    } else {
      if (current.communityActivityEnabled && !nextCommunity) {
        disabledCategories.push("community_activity");
      }
      if (current.tradeUpdatesEnabled && !nextTrade) {
        disabledCategories.push("trade_updates");
      }
      if (current.productUpdatesEnabled && !nextProduct) {
        disabledCategories.push("product_updates");
      }
    }

    for (const cat of disabledCategories) {
      await withPublicIdCollisionRetry(async (publicId) => {
        await tx.insert(emailUnsubscribeLogs).values({
          publicId,
          accountId,
          recipientEmailHash: emailHash,
          category: cat,
          source: "preference_center",
          outcome: "unsubscribed",
          createdAt: now,
        });
      });
    }

    const row = updated[0]!;
    return {
      communityActivityEnabled: row.communityActivityEnabled,
      tradeUpdatesEnabled: row.tradeUpdatesEnabled,
      productUpdatesEnabled: row.productUpdatesEnabled,
      mandatorySecurityEmailsEnabled: true as const,
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  return result;
}

/**
 * 签发高熵退订令牌：数据库仅存储 SHA-256 哈希，明文仅用于本次邮件渲染并立即出作用域释放。
 */
export async function issueUnsubscribeToken(
  db: Database,
  input: {
    accountId: number;
    category: UnsubscribeScope;
    ttlDays?: number;
    clock?: Clock;
  }
): Promise<{ rawToken: string; expiresAt: Date }> {
  const now = (input.clock ?? systemClock).now();
  const ttlDays = Math.max(1, Math.min(365, input.ttlDays ?? 30));
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashSecretToken(rawToken);

  await withPublicIdCollisionRetry(async (publicId) => {
    await db.insert(emailUnsubscribeTokens).values({
      publicId,
      accountId: input.accountId,
      category: input.category,
      tokenHash,
      expiresAt,
      createdAt: now,
    });
  });

  return { rawToken, expiresAt };
}

/**
 * GET 退订确认页专用严格只读校验：
 * 严禁修改任何数据库偏好与状态，防邮件安全扫描器预抓取误触退订；
 * 无效、不存在或过期统一抛出 `400 INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN`，不泄露账户或邮箱存在性。
 */
export async function inspectUnsubscribeTokenReadOnly(
  db: Database,
  rawToken: string,
  clock: Clock = systemClock
): Promise<{
  category: UnsubscribeScope;
  alreadyUnsubscribed: boolean;
  expiresAt: string;
}> {
  const clean = rawToken.trim();
  if (clean.length < 16) {
    throw new NotificationError(
      "INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN",
      400,
      "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置"
    );
  }

  const now = clock.now();
  const tokenHash = hashSecretToken(clean);

  const rows = await db
    .select({
      accountId: emailUnsubscribeTokens.accountId,
      category: emailUnsubscribeTokens.category,
      expiresAt: emailUnsubscribeTokens.expiresAt,
    })
    .from(emailUnsubscribeTokens)
    .where(
      and(
        eq(emailUnsubscribeTokens.tokenHash, tokenHash),
        gt(emailUnsubscribeTokens.expiresAt, now)
      )
    )
    .limit(1);

  const tokenRow = rows[0];
  if (!tokenRow) {
    throw new NotificationError(
      "INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN",
      400,
      "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置"
    );
  }

  const prefRows = await db
    .select()
    .from(emailPreferences)
    .where(eq(emailPreferences.accountId, tokenRow.accountId))
    .limit(1);

  const pref = prefRows[0];
  const scope = tokenRow.category as UnsubscribeScope;
  let alreadyUnsubscribed = false;
  if (pref) {
    if (scope === "all_optional") {
      alreadyUnsubscribed =
        !pref.communityActivityEnabled &&
        !pref.tradeUpdatesEnabled &&
        !pref.productUpdatesEnabled;
    } else {
      alreadyUnsubscribed = !isCategoryEnabledInPrefs(
        {
          communityActivityEnabled: pref.communityActivityEnabled,
          tradeUpdatesEnabled: pref.tradeUpdatesEnabled,
          productUpdatesEnabled: pref.productUpdatesEnabled,
        },
        scope
      );
    }
  }

  return {
    category: scope,
    alreadyUnsubscribed,
    expiresAt: tokenRow.expiresAt.toISOString(),
  };
}

/**
 * POST 免登录退订执行（支持页面按钮确认与 RFC 8058 一键 POST，幂等重复提交返回成功）。
 */
export async function applyUnsubscribeToken(
  deps: { db: Database; clock?: Clock },
  input: {
    rawToken: string;
    source: UnsubscribeSource;
  }
): Promise<{
  unsubscribed: true;
  category: UnsubscribeScope;
  alreadyUnsubscribed: boolean;
}> {
  const clean = input.rawToken.trim();
  if (clean.length < 16) {
    throw new NotificationError(
      "INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN",
      400,
      "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置"
    );
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const tokenHash = hashSecretToken(clean);

  return deps.db.transaction(async (tx) => {
    const tokenRows = await tx
      .select({
        accountId: emailUnsubscribeTokens.accountId,
        category: emailUnsubscribeTokens.category,
        expiresAt: emailUnsubscribeTokens.expiresAt,
      })
      .from(emailUnsubscribeTokens)
      .where(
        and(
          eq(emailUnsubscribeTokens.tokenHash, tokenHash),
          gt(emailUnsubscribeTokens.expiresAt, now)
        )
      )
      .limit(1);

    const tokenRow = tokenRows[0];
    if (!tokenRow) {
      throw new NotificationError(
        "INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN",
        400,
        "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置"
      );
    }

    const scope = tokenRow.category as UnsubscribeScope;
    await tx
      .insert(emailPreferences)
      .values({
        accountId: tokenRow.accountId,
        communityActivityEnabled: true,
        tradeUpdatesEnabled: true,
        productUpdatesEnabled: false,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: emailPreferences.accountId });

    const lockedPrefs = await tx
      .select()
      .from(emailPreferences)
      .where(eq(emailPreferences.accountId, tokenRow.accountId))
      .for("update")
      .limit(1);
    const current = lockedPrefs[0]!;

    let alreadyUnsubscribed = false;
    const patch: Partial<{
      communityActivityEnabled: boolean;
      tradeUpdatesEnabled: boolean;
      productUpdatesEnabled: boolean;
    }> = {};

    if (scope === "all_optional") {
      alreadyUnsubscribed =
        !current.communityActivityEnabled &&
        !current.tradeUpdatesEnabled &&
        !current.productUpdatesEnabled;
      patch.communityActivityEnabled = false;
      patch.tradeUpdatesEnabled = false;
      patch.productUpdatesEnabled = false;
    } else if (scope === "community_activity") {
      alreadyUnsubscribed = !current.communityActivityEnabled;
      patch.communityActivityEnabled = false;
    } else if (scope === "trade_updates") {
      alreadyUnsubscribed = !current.tradeUpdatesEnabled;
      patch.tradeUpdatesEnabled = false;
    } else if (scope === "product_updates") {
      alreadyUnsubscribed = !current.productUpdatesEnabled;
      patch.productUpdatesEnabled = false;
    } else {
      throw new NotificationError(
        "MANDATORY_EMAIL_CANNOT_UNSUBSCRIBE",
        400,
        "必要通知不可通过退订令牌关闭"
      );
    }

    if (!alreadyUnsubscribed) {
      await tx
        .update(emailPreferences)
        .set({ ...patch, updatedAt: now })
        .where(eq(emailPreferences.accountId, tokenRow.accountId));
    }

    const contact = await getAccountEmailContactForNotification(
      deps.db,
      tokenRow.accountId
    ).catch(() => null);
    const emailHash = contact?.email
      ? hashEmailForNotification(contact.email)
      : `acct:${tokenRow.accountId}`;

    await withPublicIdCollisionRetry(async (publicId) => {
      await tx.insert(emailUnsubscribeLogs).values({
        publicId,
        accountId: tokenRow.accountId,
        recipientEmailHash: emailHash,
        category: scope,
        source: input.source,
        outcome: alreadyUnsubscribed ? "idempotent_already_unsubscribed" : "unsubscribed",
        createdAt: now,
      });
    });

    return {
      unsubscribed: true as const,
      category: scope,
      alreadyUnsubscribed,
    };
  });
}

export async function upsertEmailSuppression(
  db: Database,
  input: {
    email: string;
    reason: "hard_bounce" | "spam_complaint";
    providerDetail?: string;
    clock?: Clock;
  }
): Promise<void> {
  const now = (input.clock ?? systemClock).now();
  const emailHash = hashEmailForNotification(input.email);
  const emailMasked = maskEmailForNotification(input.email);
  const detail = (input.providerDetail ?? "").slice(0, 500);

  await db
    .insert(emailSuppressions)
    .values({
      emailHash,
      emailMasked,
      reason: input.reason,
      providerDetail: detail,
      active: true,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: emailSuppressions.emailHash,
      set: {
        reason: input.reason,
        providerDetail: detail,
        active: true,
        updatedAt: now,
      },
    });
}

export async function clearEmailSuppression(
  db: Database,
  email: string,
  clock: Clock = systemClock
): Promise<void> {
  const now = clock.now();
  await db
    .update(emailSuppressions)
    .set({ active: false, updatedAt: now })
    .where(eq(emailSuppressions.emailHash, hashEmailForNotification(email)));
}

export async function isEmailSuppressed(db: Database, email: string): Promise<boolean> {
  const rows = await db
    .select({ id: emailSuppressions.id })
    .from(emailSuppressions)
    .where(
      and(
        eq(emailSuppressions.emailHash, hashEmailForNotification(email)),
        eq(emailSuppressions.active, true)
      )
    )
    .limit(1);
  return rows.length > 0;
}
