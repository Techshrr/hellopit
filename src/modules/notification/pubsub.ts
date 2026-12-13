import type Redis from "ioredis";
import type { NotificationStreamSignal } from "./types";

export function userNotificationChannel(accountId: number): string {
  return `hp:notify:user:${accountId}`;
}

export function topicRepliesChannel(topicPublicId: string): string {
  return `hp:notify:topic:${topicPublicId}`;
}

/**
 * 通过 Redis Pub/Sub 发送瞬时 SSE 唤醒信号；Redis 仅作扇出传输，不做持久化存储。
 */
export async function publishNotificationSignal(
  redis: Redis | undefined,
  channel: string,
  signal: NotificationStreamSignal
): Promise<void> {
  if (!redis) return;
  try {
    await redis.publish(channel, JSON.stringify(signal));
  } catch {
    // Pub/Sub 瞬时抖动不得破坏数据库持久化或主业务事务，客户端断线重连后经 REST 补齐
  }
}
