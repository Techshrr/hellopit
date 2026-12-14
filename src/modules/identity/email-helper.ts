import type Redis from "ioredis";
import type { MailAdapter } from "@/shared/adapters";
import type { Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import {
  resolveDefaultEmailDispatchPort,
  type EmailDispatchPort,
  type TemplatedEmailDirectInput,
} from "@/shared/ports/email-dispatch";

export interface IdentityMailDispatchContext {
  db: Database;
  redis?: Redis;
  mailAdapter: MailAdapter;
  clock?: Clock;
  appUrl?: string;
  emailDispatchPort?: EmailDispatchPort;
}

/**
 * 统一委托集中式 `EmailDispatchPort`（路径 A 即时渲染直发），
 * 严禁在 `identity` 模块中硬编码邮件正文或反向导入 `notification`。
 */
export async function dispatchIdentityTemplatedEmail(
  deps: IdentityMailDispatchContext,
  input: TemplatedEmailDirectInput
): Promise<{
  accepted: boolean;
  messageId?: string;
  blockedReason?: "allowlist" | "suppression";
}> {
  const port =
    deps.emailDispatchPort ??
    resolveDefaultEmailDispatchPort({
      db: deps.db,
      redis: deps.redis,
      mailAdapter: deps.mailAdapter,
      clock: deps.clock,
      appUrl: deps.appUrl,
    });

  if (!port) {
    throw new Error(
      "EmailDispatchPort is not configured; call registerDefaultEmailDispatchFactory at composition root"
    );
  }

  return port.sendTemplatedEmailNow(input);
}

export function maskEmailForSecurityAlert(email: string): string {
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
