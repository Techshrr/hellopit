import { createNotificationEmailDispatchPort } from "../src/modules/notification";
import { registerDefaultEmailDispatchFactory } from "../src/shared/ports/email-dispatch";

registerDefaultEmailDispatchFactory((ctx) =>
  createNotificationEmailDispatchPort({
    db: ctx.db,
    redis: ctx.redis,
    mailAdapter: ctx.mailAdapter,
    clock: ctx.clock,
    appUrl: ctx.appUrl,
  })
);
