import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { getRedis } from "@/shared/redis";
import type { DiscussionDeps } from "./service";

export function getDiscussionDeps(): DiscussionDeps {
  const env = getEnv();
  return {
    db: getDb(),
    redis: getRedis(),
    clock: systemClock,
    appUrl: env.APP_URL,
    mediaPublicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
    tl0TopicLimitPerWindow: env.TL0_TOPIC_LIMIT_PER_WINDOW,
    tl0TopicWindowSeconds: env.TL0_TOPIC_WINDOW_SECONDS,
    tl0AllowExternalLinks: env.TL0_ALLOW_EXTERNAL_LINKS ?? false,
    replySelfBumpCooldownMinutes: env.REPLY_SELF_BUMP_COOLDOWN_MINUTES,
    replyPageSize: env.REPLY_PAGE_SIZE,
  };
}
