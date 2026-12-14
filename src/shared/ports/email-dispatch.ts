import type Redis from "ioredis";
import type { MailAdapter } from "../adapters/mail";
import type { Clock } from "../clock";
import type { Database } from "../db";
import type { LanguageCode } from "../i18n/format";

/**
 * 携带一次性明文安全 Token 的路径 A 即时直发事件（严禁落库 `outbox_events` / `email_deliveries` / 日志）。
 */
export type DirectTemplatedEmailEventType =
  | "identity.email_verification.requested.v1"
  | "identity.password_reset.requested.v1"
  | "identity.email_change.requested.v1"
  | "merchant.member.invited.v1"
  | "merchant.ownership_transfer.invited.v1"
  | "legal.privacy_request.verify.v1";

/**
 * 极简认证邮件直发端口（L0 共享契约）：
 * 用于 `identity`/`merchant`/`legal` 在不反向导入 `notification` 内部实现的前提下，
 * 委托组合根注入的集中渲染直发网关发送包含一次性明文安全 Token 的即时邮件。
 */
export interface TemplatedEmailDirectInput {
  eventType: DirectTemplatedEmailEventType;
  to: string;
  locale?: LanguageCode | string | null;
  timeZone?: string | null;
  variables: Record<string, string | number | boolean>;
  idempotencyKey: string;
  recipientAccountId?: number | null;
  accountPublicId?: string;
}

export interface EmailDispatchPort {
  sendTemplatedEmailNow(input: TemplatedEmailDirectInput): Promise<{
    accepted: boolean;
    messageId?: string;
    blockedReason?: "allowlist" | "suppression";
  }>;
}

export interface EmailDispatchFactoryContext {
  db: Database;
  redis?: Redis;
  mailAdapter: MailAdapter;
  clock?: Clock;
  appUrl?: string;
}

export type EmailDispatchPortFactory = (
  ctx: EmailDispatchFactoryContext
) => EmailDispatchPort;

let registeredDefaultFactory: EmailDispatchPortFactory | null = null;

/**
 * 由组合根（Next.js 应用层、Worker 或测试启动钩子）注册默认实现工厂，
 * 严禁由低层模块静态 import `notification`。
 */
export function registerDefaultEmailDispatchFactory(
  factory: EmailDispatchPortFactory
): void {
  registeredDefaultFactory = factory;
}

export function resolveDefaultEmailDispatchPort(
  ctx: EmailDispatchFactoryContext
): EmailDispatchPort | null {
  return registeredDefaultFactory ? registeredDefaultFactory(ctx) : null;
}

/**
 * 日志/Tracing URL 脱敏工具：剥除携带敏感一次性 Token 的 Query 参数，绝不落入可观测存储。
 */
export function sanitizeTokenUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has("token")) {
      parsed.searchParams.set("token", "[REDACTED]");
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/([?&]token=)[^&#\s]+/gi, "$1[REDACTED]");
  }
}
