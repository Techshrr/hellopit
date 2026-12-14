import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type Redis from "ioredis";
import {
  evaluateEmailDomainAllowance,
  getAccountPreferences,
} from "@/modules/identity";
import type { MailAdapter } from "@/shared/adapters";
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

export function hashEmailForDeliveryAudit(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex");
}

export function maskEmailForDeliveryAudit(email: string): string {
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

export function isKnownOutboxEmailEventType(eventType: string): boolean {
  const route = ROUTE_BY_EVENT_TYPE.get(eventType);
  return Boolean(route && route.deliveryPath === "outbox_b");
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

      const rendered = renderEmailTemplate({
        templateId,
        locale: fmtCtx.locale,
        timeZone: fmtCtx.timeZone,
        appUrl: deps.appUrl,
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
 * 路径 B：BullMQ Worker 消费 `outbox_events` 邮件事件处理器。
 * 遵循 Pre-Send Gate：发送前实时复查中央邮箱白名单，若域名已被移出则落库 `blocked_allowlist`
 * 并**正常返回结束 Job**，严禁抛异常退避重试或进 `dead_letter`。
 */
export async function deliverOutboxEmailJob(
  deps: NotificationEmailDispatchDeps,
  payload: OutboxEmailJobPayload
): Promise<{
  delivered: boolean;
  status: "sent" | "blocked_allowlist" | "already_processed";
  templateId: string;
}> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const route = ROUTE_BY_EVENT_TYPE.get(payload.eventType);
  const templateId = payload.templateId ?? route?.templateId;
  if (!templateId) {
    throw new Error(`Unknown outbox email eventType: ${payload.eventType}`);
  }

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
      category: route?.category ?? "mandatory",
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

  const fmtCtx = await resolveRecipientFormattingContext(deps, {
    recipientAccountId: payload.recipientAccountId,
    locale: payload.locale,
    timeZone: payload.timeZone,
  });

  const rendered = renderEmailTemplate({
    templateId,
    locale: fmtCtx.locale,
    timeZone: fmtCtx.timeZone,
    appUrl: deps.appUrl,
    variables: payload.variables,
  });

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
}
