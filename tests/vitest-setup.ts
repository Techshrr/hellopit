import { afterAll } from "vitest";
import { createNotificationEmailDispatchPort } from "../src/modules/notification";
import { registerDefaultEmailDispatchFactory } from "../src/shared/ports/email-dispatch";
import { closeSharedRedis } from "../src/shared/redis";
import { TEST_REDIS_URL } from "./helpers/env-guard";

if (!process.env.REDIS_URL) {
  process.env.REDIS_URL = TEST_REDIS_URL;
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

afterAll(async () => {
  await closeSharedRedis();
});
