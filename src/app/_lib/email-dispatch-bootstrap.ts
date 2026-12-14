import { createNotificationEmailDispatchPort } from "@/modules/notification";
import { registerDefaultEmailDispatchFactory } from "@/shared/ports/email-dispatch";

let registered = false;

/**
 * 在应用组合根注册集中邮件渲染直发实现到 L0 `EmailDispatchPort`，
 * 确保 `identity`/`merchant`/`legal` 均走 `notification` 统一模板目录而不反向导入。
 */
export function ensureEmailDispatchRegistered(): void {
  if (registered) {
    return;
  }
  registerDefaultEmailDispatchFactory((ctx) =>
    createNotificationEmailDispatchPort({
      db: ctx.db,
      redis: ctx.redis,
      mailAdapter: ctx.mailAdapter,
      clock: ctx.clock,
      appUrl: ctx.appUrl,
    })
  );
  registered = true;
}
