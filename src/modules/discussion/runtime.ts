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
    merchantNewAgeHours: env.MERCHANT_NEW_AGE_HOURS,
    merchantNewTopicLimitPerWindow: env.MERCHANT_NEW_TOPIC_LIMIT_PER_WINDOW,
    merchantTopicLimitPerWindow: env.MERCHANT_TOPIC_LIMIT_PER_WINDOW,
    merchantTopicWindowSeconds: env.MERCHANT_TOPIC_WINDOW_SECONDS,
    merchantOperatorTopicLimitPerWindow: env.MERCHANT_OPERATOR_TOPIC_LIMIT_PER_WINDOW,
    replySelfBumpCooldownMinutes: env.REPLY_SELF_BUMP_COOLDOWN_MINUTES,
    replyPageSize: env.REPLY_PAGE_SIZE,
  };
}
