import { getDb } from "@/shared/db";
import { getRedis } from "@/shared/redis";
import type { NotificationDeps } from "./service";

export function getNotificationDeps(): NotificationDeps {
  return {
    db: getDb(),
    redis: getRedis(),
  };
}
