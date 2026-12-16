import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type Redis from "ioredis";
import {
  evaluateEmailDomainAllowance,
  getAccountPreferences,
} from "@/modules/identity";
import type { MailAdapter } from "@/shared/adapters";
import { getPublicSiteBranding, getPublicSiteSettings } from "@/shared/branding";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import {
  sanitizeTokenUrlForLog,
  type DirectTemplatedEmailEventType,
  type EmailDispatchPort,
  type TemplatedEmailDirectInput,
} from "@/shared/ports/email-dispatch";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  getOrCreateEmailPreferences,
  hashEmailForNotification,
  isCategoryEnabledInPrefs,
  isEmailSuppressed,
  isOptionalEmailCategory,
  issueUnsubscribeToken,
  maskEmailForNotification,
  upsertEmailSuppression,
} from "./email-preferences-service";
import {
  EMAIL_SCENARIO_ROUTES,
  renderEmailTemplate,
  type EmailTemplateId,
  type EmailTemplateVariables,
} from "./email-templates";
import { emailDeliveries } from "./schema";

const logger = createLogger("notification-email-dispatch");

export const OUTBOX_TEMPLATED_EMAIL_EVENT_PREFIX = "email.templated." as const;

export interface NotificationEmailDispatchDeps {
  db: Database;
  redis?: Redis;
  mailAdapter: MailAdapter;
  clock?: Clock;
  appUrl?: string;
}

export interface OutboxEmailJobPayload {
  eventType: string;
  templateId?: EmailTemplateId;
  idempotencyKey?: string;
  outboxEventId?: number;
  to: string;
  recipientAccountId?: number | null;
  locale?: string | null;
  timeZone?: string | null;
  variables: EmailTemplateVariables;
}

const DIRECT_EVENT_TO_TEMPLATE: Record<DirectTemplatedEmailEventType, EmailTemplateId> = {
  "identity.email_verification.requested.v1": "account.email_verification",
  "identity.password_reset.requested.v1": "account.password_reset",
  "identity.email_change.requested.v1": "account.email_change_confirm",
  "merchant.member.invited.v1": "merchant.member_invited",
  "merchant.ownership_transfer.invited.v1": "merchant.ownership_transfer_invited",
  "legal.privacy_request.verify.v1": "privacy.verification_required",
};

const ROUTE_BY_EVENT_TYPE = new Map(
  EMAIL_SCENARIO_ROUTES.map((r) => [r.eventType, r] as const)
);

export const hashEmailForDeliveryAudit = hashEmailForNotification;
export const maskEmailForDeliveryAudit = maskEmailForNotification;

export function isKnownOutboxEmailEventType(eventType: string): boolean {
  const route = ROUTE_BY_EVENT_TYPE.get(eventType);
  return Boolean(route && route.deliveryPath === "outbox_b");
}

function isPermanentBounceError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /SMTP error \(5\d\d\)|permanent|550\s/i.test(msg);
}

async function recordEmailDeliveryAudit(
  db: Database,
  input: {
    outboxEventId?: number | null;
    idempotencyKey: string;
    eventType: string;
    templateId: string;
    category: string;
    deliveryPath: "direct_a" | "outbox_b";
    recipientAccountId?: number | null;
    recipientEmail: string;
    effectiveLocale: string;
    fallbackUsed: boolean;
    status:
      | "sent"
      | "blocked_allowlist"
      | "skipped_unsubscribed"
      | "suppressed"
      | "failed_transient"
      | "failed_permanent";
    providerMessageId?: string | null;
    errorCode?: string | null;
    now: Date;
    sentAt?: Date | null;
  }
): Promise<void> {
  await withPublicIdCollisionRetry(async (publicId) => {
    await db
      .insert(emailDeliveries)
      .values({
        publicId,
        outboxEventId: input.outboxEventId ?? null,
        idempotencyKey: input.idempotencyKey,
        eventType: input.eventType,
        templateId: input.templateId,
        category: input.category,
        deliveryPath: input.deliveryPath,
        recipientAccountId: input.recipientAccountId ?? null,
        recipientEmailHash: hashEmailForDeliveryAudit(input.recipientEmail),
        recipientEmailMasked: maskEmailForDeliveryAudit(input.recipientEmail),
        effectiveLocale: input.effectiveLocale,
        fallbackUsed: input.fallbackUsed,
        status: input.status,
        providerMessageId: input.providerMessageId ?? null,
        errorCode: input.errorCode ?? null,
        createdAt: input.now,
        sentAt: input.sentAt ?? null,
      })
      .onConflictDoNothing({ target: emailDeliveries.idempotencyKey });
  });
}

async function resolveRecipientFormattingContext(
  deps: NotificationEmailDispatchDeps,
  input: {
    recipientAccountId?: number | null;
    locale?: string | null;
    timeZone?: string | null;
  }
): Promise<{ locale: string | null; timeZone: string | null }> {
  if (input.locale && input.timeZone) {
    return { locale: input.locale, timeZone: input.timeZone };
  }
  if (input.recipientAccountId) {
    const prefs = await getAccountPreferences(deps.db, input.recipientAccountId).catch(
      () => null
    );
    if (prefs) {
      return {
        locale: input.locale ?? prefs.locale,
        timeZone: input.timeZone ?? prefs.timeZone,
      };
    }
  }
  return {
    locale: input.locale ?? null,
    timeZone: input.timeZone ?? null,
  };
}

/**
 * 创建 `notification` 实现的 L0 邮件直发端口（路径 A：含一次性明文安全 Token）。
 * 严禁把明文 Token 写入 `outbox_events`、`email_deliveries` 或日志。
 */
export function createNotificationEmailDispatchPort(
  deps: NotificationEmailDispatchDeps
): EmailDispatchPort {
  return {
    async sendTemplatedEmailNow(input: TemplatedEmailDirectInput) {
      const clock = deps.clock ?? systemClock;
      const now = clock.now();
      const templateId = DIRECT_EVENT_TO_TEMPLATE[input.eventType];
      if (!templateId) {
        throw new Error(`Unsupported direct email event: ${input.eventType}`);
      }

      // 实时复查中央邮箱白名单（Default Deny）
      const allowance = await evaluateEmailDomainAllowance(
        { db: deps.db, redis: deps.redis, clock },
        input.to,
        { expectEmailAddress: true }
      );
      if (!allowance.allowed) {
        await recordEmailDeliveryAudit(deps.db, {
          idempotencyKey: input.idempotencyKey,
          eventType: input.eventType,
          templateId,
          category: "mandatory",
          deliveryPath: "direct_a",
          recipientAccountId: input.recipientAccountId,
          recipientEmail: input.to,
          effectiveLocale: "zh-CN",
          fallbackUsed: false,
          status: "blocked_allowlist",
          errorCode: "EMAIL_DOMAIN_NOT_ALLOWED",
          now,
        });
        logger.warn("Blocked direct templated email due to domain allowlist", {
          eventType: input.eventType,
          templateId,
          recipientMasked: maskEmailForDeliveryAudit(input.to),
          allowlistStatus: allowance.status,
        });
        return { accepted: false, blockedReason: "allowlist" };
      }

      const fmtCtx = await resolveRecipientFormattingContext(deps, {
        recipientAccountId: input.recipientAccountId,
        locale: input.locale,
        timeZone: input.timeZone,
      });

      const appBaseUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
      const [branding, siteSettings] = await Promise.all([
        getPublicSiteBranding(deps.db, deps.redis).catch(() => null),
        getPublicSiteSettings(deps.db, deps.redis).catch(() => null),
      ]);
      const emailLogoPath = branding?.assets.email_logo?.url ?? null;

      const rendered = renderEmailTemplate({
        templateId,
        locale: fmtCtx.locale,
        timeZone: fmtCtx.timeZone,
        appUrl: deps.appUrl,
        brandLogoUrl: emailLogoPath ? `${appBaseUrl}${emailLogoPath}` : null,
        siteName: siteSettings?.siteName,
        siteTagline: siteSettings?.tagline,
        variables: input.variables,
      });

      try {
        const result = await deps.mailAdapter.send({
          to: input.to,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          headers: rendered.headers,
          idempotencyKey: input.idempotencyKey,
        });

        await recordEmailDeliveryAudit(deps.db, {
          idempotencyKey: input.idempotencyKey,
          eventType: input.eventType,
          templateId: rendered.templateId,
          category: rendered.category,
          deliveryPath: "direct_a",
          recipientAccountId: input.recipientAccountId,
          recipientEmail: input.to,
          effectiveLocale: rendered.effectiveLocale,
          fallbackUsed: rendered.fallbackUsed,
          status: "sent",
          providerMessageId: result.messageId,
          now,
          sentAt: now,
        });

        return { accepted: true, messageId: result.messageId };
      } catch (error) {
        const sanitizedMessage =
          error instanceof Error ? sanitizeTokenUrlForLog(error.message) : "send_failed";
        await recordEmailDeliveryAudit(deps.db, {
          idempotencyKey: input.idempotencyKey,
          eventType: input.eventType,
          templateId: rendered.templateId,
          category: rendered.category,
          deliveryPath: "direct_a",
          recipientAccountId: input.recipientAccountId,
          recipientEmail: input.to,
          effectiveLocale: rendered.effectiveLocale,
          fallbackUsed: rendered.fallbackUsed,
          status: "failed_transient",
          errorCode: "DIRECT_SEND_FAILED",
          now,
        }).catch(() => undefined);

        logger.warn("Direct templated email delivery failed", {
          eventType: input.eventType,
          templateId: rendered.templateId,
          recipientMasked: maskEmailForDeliveryAudit(input.to),
          error: sanitizedMessage,
        });
        throw error;
      }
    },
  };
}

/**
 * 路径 B：BullMQ Worker 消费 `outbox_events` 邮件事件处理器（完整三重复查 Pre-Send Gate）：
 * 1. Check 1（中央白名单唯一事实源）：拦截写 `blocked_allowlist` 并正常结束 Job；
 * 2. Check 2（偏好与退订复查）：对可选类别拦截写 `skipped_unsubscribed` 并正常结束 Job；
 * 3. Check 3（硬退信与投诉抑制）：拦截写 `suppressed` 并正常结束 Job；SMTP 5xx 永久失败自动入抑制库且停止重试；
 * 4. 可选类邮件实际发送前签发退订 Token 附带 RFC 8058 一键退订头。
 */
export async function deliverOutboxEmailJob(
  deps: NotificationEmailDispatchDeps,
  payload: OutboxEmailJobPayload
): Promise<{
  delivered: boolean;
  status:
    | "sent"
    | "blocked_allowlist"
    | "skipped_unsubscribed"
    | "suppressed"
    | "failed_permanent"
    | "already_processed";
  templateId: string;
}> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const route = ROUTE_BY_EVENT_TYPE.get(payload.eventType);
  const templateId = payload.templateId ?? route?.templateId;
  if (!templateId) {
    throw new Error(`Unknown outbox email eventType: ${payload.eventType}`);
  }

  const category = route?.category ?? "mandatory";
  const idempotencyKey =
    payload.idempotencyKey ??
    `outbox-mail:${payload.outboxEventId ?? crypto.randomUUID()}:${templateId}`;

  const existing = await deps.db
    .select({ status: emailDeliveries.status })
    .from(emailDeliveries)
    .where(eq(emailDeliveries.idempotencyKey, idempotencyKey))
    .limit(1);
  if (existing[0]) {
    return {
      delivered: existing[0].status === "sent",
      status: "already_processed",
      templateId,
    };
  }

  // Check 1：实时校验全站中央邮箱域名白名单
  const allowance = await evaluateEmailDomainAllowance(
    { db: deps.db, redis: deps.redis, clock },
    payload.to,
    { expectEmailAddress: true }
  );
  if (!allowance.allowed) {
    await recordEmailDeliveryAudit(deps.db, {
      outboxEventId: payload.outboxEventId ?? null,
      idempotencyKey,
      eventType: payload.eventType,
      templateId,
      category,
      deliveryPath: "outbox_b",
      recipientAccountId: payload.recipientAccountId,
      recipientEmail: payload.to,
      effectiveLocale: "zh-CN",
      fallbackUsed: false,
      status: "blocked_allowlist",
      errorCode: "EMAIL_DOMAIN_NOT_ALLOWED",
      now,
    });
    logger.warn("Worker pre-send gate blocked outbox email due to domain allowlist", {
      eventType: payload.eventType,
      templateId,
      outboxEventId: payload.outboxEventId,
      recipientMasked: maskEmailForDeliveryAudit(payload.to),
      allowlistStatus: allowance.status,
    });
    return {
      delivered: false,
      status: "blocked_allowlist",
      templateId,
    };
  }

  // Check 2：实时复查可选类别退订偏好
  if (isOptionalEmailCategory(category) && payload.recipientAccountId) {
    const prefs = await getOrCreateEmailPreferences(
      deps.db,
      payload.recipientAccountId,
      clock
    );
    if (!isCategoryEnabledInPrefs(prefs, category)) {
      await recordEmailDeliveryAudit(deps.db, {
        outboxEventId: payload.outboxEventId ?? null,
        idempotencyKey,
        eventType: payload.eventType,
        templateId,
        category,
        deliveryPath: "outbox_b",
        recipientAccountId: payload.recipientAccountId,
        recipientEmail: payload.to,
        effectiveLocale: "zh-CN",
        fallbackUsed: false,
        status: "skipped_unsubscribed",
        errorCode: "USER_UNSUBSCRIBED",
        now,
      });
      logger.info("Worker pre-send gate skipped email due to user unsubscribe preference", {
        eventType: payload.eventType,
        templateId,
        category,
        recipientMasked: maskEmailForDeliveryAudit(payload.to),
      });
      return {
        delivered: false,
        status: "skipped_unsubscribed",
        templateId,
      };
    }
  }

  // Check 3：复查硬退信与投诉抑制状态（阻断非极高安全通知继续骚扰）
  const suppressed = await isEmailSuppressed(deps.db, payload.to);
  if (suppressed) {
    await recordEmailDeliveryAudit(deps.db, {
      outboxEventId: payload.outboxEventId ?? null,
      idempotencyKey,
      eventType: payload.eventType,
      templateId,
      category,
      deliveryPath: "outbox_b",
      recipientAccountId: payload.recipientAccountId,
      recipientEmail: payload.to,
      effectiveLocale: "zh-CN",
      fallbackUsed: false,
      status: "suppressed",
      errorCode: "EMAIL_SUPPRESSED",
      now,
    });
    logger.warn("Worker pre-send gate suppressed email due to prior hard bounce or complaint", {
      eventType: payload.eventType,
      templateId,
      recipientMasked: maskEmailForDeliveryAudit(payload.to),
    });
    return {
      delivered: false,
      status: "suppressed",
      templateId,
    };
  }

  const fmtCtx = await resolveRecipientFormattingContext(deps, {
    recipientAccountId: payload.recipientAccountId,
    locale: payload.locale,
    timeZone: payload.timeZone,
  });

  const appUrl = (deps.appUrl ?? "http://localhost:3000").replace(/\/+$/, "");
  let unsubscribeUrl: string | undefined;
  if (isOptionalEmailCategory(category) && payload.recipientAccountId) {
    const issued = await issueUnsubscribeToken(deps.db, {
      accountId: payload.recipientAccountId,
      category,
      clock,
    });
    unsubscribeUrl = `${appUrl}/email/unsubscribe?token=${encodeURIComponent(issued.rawToken)}`;
  }

  const [branding, siteSettings] = await Promise.all([
    getPublicSiteBranding(deps.db, deps.redis).catch(() => null),
    getPublicSiteSettings(deps.db, deps.redis).catch(() => null),
  ]);
  const emailLogoPath = branding?.assets.email_logo?.url ?? null;

  const rendered = renderEmailTemplate({
    templateId,
    locale: fmtCtx.locale,
    timeZone: fmtCtx.timeZone,
    appUrl,
    unsubscribeUrl,
    brandLogoUrl: emailLogoPath ? `${appUrl}${emailLogoPath}` : null,
    siteName: siteSettings?.siteName,
    siteTagline: siteSettings?.tagline,
    variables: payload.variables,
  });

  try {
    const sendResult = await deps.mailAdapter.send({
      to: payload.to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      headers: rendered.headers,
      idempotencyKey,
    });

    await recordEmailDeliveryAudit(deps.db, {
      outboxEventId: payload.outboxEventId ?? null,
      idempotencyKey,
      eventType: payload.eventType,
      templateId: rendered.templateId,
      category: rendered.category,
      deliveryPath: "outbox_b",
      recipientAccountId: payload.recipientAccountId,
      recipientEmail: payload.to,
      effectiveLocale: rendered.effectiveLocale,
      fallbackUsed: rendered.fallbackUsed,
      status: "sent",
      providerMessageId: sendResult.messageId,
      now,
      sentAt: now,
    });

    return {
      delivered: true,
      status: "sent",
      templateId: rendered.templateId,
    };
  } catch (error) {
    if (isPermanentBounceError(error)) {
      const detail = error instanceof Error ? error.message : String(error);
      await upsertEmailSuppression(deps.db, {
        email: payload.to,
        reason: "hard_bounce",
        providerDetail: detail,
        clock,
      });
      await recordEmailDeliveryAudit(deps.db, {
        outboxEventId: payload.outboxEventId ?? null,
        idempotencyKey,
        eventType: payload.eventType,
        templateId: rendered.templateId,
        category: rendered.category,
        deliveryPath: "outbox_b",
        recipientAccountId: payload.recipientAccountId,
        recipientEmail: payload.to,
        effectiveLocale: rendered.effectiveLocale,
        fallbackUsed: rendered.fallbackUsed,
        status: "failed_permanent",
        errorCode: "HARD_BOUNCE_5XX",
        now,
      });
      logger.error("Permanent SMTP 5xx bounce; recipient added to suppression list", {
        eventType: payload.eventType,
        templateId: rendered.templateId,
        recipientMasked: maskEmailForDeliveryAudit(payload.to),
      });
      return {
        delivered: false,
        status: "failed_permanent",
        templateId: rendered.templateId,
      };
    }
    throw error;
  }
}
