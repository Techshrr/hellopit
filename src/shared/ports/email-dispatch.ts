import type { LanguageCode } from "../i18n/format";

/**
 * 极简认证邮件直发端口（L0 共享契约）：
 * 用于 `identity` 在不反向导入 `notification` 内部实现的前提下，
 * 委托组合根注入的集中渲染直发网关发送包含一次性明文安全 Token 的即时认证邮件。
 * 明文 Token 仅存在于本次调用短暂内存作用域，严禁落库 `outbox_events` 或写入日志/Tracing。
 */
export interface TemplatedEmailDirectInput {
  eventType:
    | "identity.email_verification.requested.v1"
    | "identity.password_reset.requested.v1"
    | "identity.email_change.requested.v1";
  to: string;
  locale?: LanguageCode | string | null;
  timeZone?: string | null;
  variables: Record<string, string | number | boolean>;
  idempotencyKey: string;
  accountPublicId?: string;
}

export interface EmailDispatchPort {
  sendTemplatedEmailNow(input: TemplatedEmailDirectInput): Promise<{
    accepted: boolean;
    messageId?: string;
    blockedReason?: "allowlist" | "suppression";
  }>;
}
