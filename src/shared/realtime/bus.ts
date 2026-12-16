import type Redis from "ioredis";
import { getRedis } from "../redis";
import type { RealtimeEvent, RealtimeEventKind } from "./types";

const BUFFER_PREFIX = "hp:rt:buf:";
const BUFFER_MAX_ITEMS = 150;
const BUFFER_TTL_SECONDS = 900;
const EPOCH_OFFSET_MS = 1_700_000_000_000;
const PUBLISH_TIMEOUT_MS = 1_500;
const FAILURE_COOLDOWN_MS = 10_000;

let seqCounter = 0;
const failedPublishUntil = new WeakMap<Redis, number>();

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Realtime publish timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export function publicGlobalChannel(): string {
  return "hp:rt:public:global";
}

export function publicPinsChannel(): string {
  return "hp:rt:public:pins";
}

export function publicTabChannel(tabSlug: string): string {
  return `hp:rt:public:tab:${tabSlug}`;
}

export function publicNodeChannel(nodeSlug: string): string {
  return `hp:rt:public:node:${nodeSlug}`;
}

export function publicTopicChannel(topicPublicId: string): string {
  return `hp:rt:public:topic:${topicPublicId}`;
}

export function privateUserChannel(accountId: number): string {
  return `hp:rt:user:${accountId}`;
}

export function privateMerchantChannel(merchantId: number): string {
  return `hp:rt:merchant:${merchantId}`;
}

export function privateAdminChannel(): string {
  return "hp:rt:admin";
}

function nextEventIdAndScore(nowMs: number = Date.now()): {
  id: string;
  score: number;
  ts: number;
} {
  seqCounter = (seqCounter + 1) % 1_000;
  const padded = String(seqCounter).padStart(3, "0");
  const relativeMs = Math.max(0, nowMs - EPOCH_OFFSET_MS);
  return {
    id: `${nowMs}-${padded}`,
    score: relativeMs * 1_000 + seqCounter,
    ts: nowMs,
  };
}

export function parseEventIdScore(lastEventId: string | null | undefined): number | null {
  if (!lastEventId) return null;
  const trimmed = lastEventId.trim();
  const match = /^(\d{10,16})(?:-(\d{1,4}))?$/.exec(trimmed);
  if (!match?.[1]) return null;
  const ts = Number(match[1]);
  const seq = match[2] ? Number(match[2]) % 1_000 : 0;
  if (!Number.isFinite(ts) || !Number.isFinite(seq)) return null;
  return Math.max(0, ts - EPOCH_OFFSET_MS) * 1_000 + seq;
}

async function ensureConnected(redis: Redis): Promise<void> {
  if (redis.status === "wait") {
    await redis.connect();
  }
}

/**
 * 向 Redis Pub/Sub 扇出实时事件并写入近期环形 ZSET 缓存，以支持断线重连 `Last-Event-ID` 增量回放。
 * 绝不抛出异常以免干扰主数据库事务后的业务响应。
 */
export async function publishRealtimeEvent(
  channelsInput: string | readonly string[],
  kind: RealtimeEventKind,
  scope: string,
  payload: Record<string, unknown>,
  redisClient?: Redis | null
): Promise<RealtimeEvent | null> {
  const channels = Array.from(
    new Set((Array.isArray(channelsInput) ? channelsInput : [channelsInput]).filter(Boolean))
  );
  if (channels.length === 0) return null;

  const { id, score, ts } = nextEventIdAndScore();
  const event: RealtimeEvent = {
    id,
    kind,
    scope,
    ts,
    payload,
  };
  const serialized = JSON.stringify(event);

  const redis = redisClient ?? getRedis();
  const cooldownUntil = failedPublishUntil.get(redis) ?? 0;
  if (Date.now() < cooldownUntil) {
    return null;
  }

  try {
    await withTimeout(
      (async () => {
        await ensureConnected(redis);
        const pipeline = redis.pipeline();
        const skipBuffer = kind === "session.revoked";
        for (const ch of channels) {
          if (!skipBuffer) {
            const bufKey = `${BUFFER_PREFIX}${ch}`;
            pipeline.zadd(bufKey, score, serialized);
            pipeline.zremrangebyrank(bufKey, 0, -(BUFFER_MAX_ITEMS + 1));
            pipeline.expire(bufKey, BUFFER_TTL_SECONDS);
          }
          pipeline.publish(ch, serialized);
        }
        await pipeline.exec();
      })(),
      PUBLISH_TIMEOUT_MS
    );
    failedPublishUntil.delete(redis);
    return event;
  } catch {
    failedPublishUntil.set(redis, Date.now() + FAILURE_COOLDOWN_MS);
    return null;
  }
}

/**
 * 依据 `Last-Event-ID` 从订阅频道对应的 Redis ZSET 环形缓存回放缺失事件，自动去重并按时间排序。
 */
export async function replayRealtimeEvents(
  redis: Redis,
  channels: readonly string[],
  lastEventId: string | null | undefined,
  limit = 100
): Promise<RealtimeEvent[]> {
  const minScore = parseEventIdScore(lastEventId);
  if (minScore === null || channels.length === 0) {
    return [];
  }

  try {
    await ensureConnected(redis);
    const seen = new Set<string>();
    const collected: Array<{ score: number; evt: RealtimeEvent }> = [];

    for (const ch of channels) {
      const bufKey = `${BUFFER_PREFIX}${ch}`;
      const rows = await redis.zrangebyscore(
        bufKey,
        `(${minScore}`,
        "+inf",
        "WITHSCORES",
        "LIMIT",
        0,
        limit
      );
      for (let i = 0; i < rows.length; i += 2) {
        const raw = rows[i];
        const scoreStr = rows[i + 1];
        if (!raw || !scoreStr) continue;
        try {
          const evt = JSON.parse(raw) as RealtimeEvent;
          if (!evt.id || seen.has(evt.id)) continue;
          seen.add(evt.id);
          collected.push({
            score: Number(scoreStr) || Math.max(0, evt.ts - EPOCH_OFFSET_MS) * 1_000,
            evt,
          });
        } catch {
          // ignore malformed buffer item
        }
      }
    }

    collected.sort((a, b) => a.score - b.score);
    return collected.slice(0, limit).map((item) => item.evt);
  } catch {
    return [];
  }
}

export async function acquireSseConnectionSlot(
  redis: Redis,
  slotKey: string,
  maxConcurrent: number,
  ttlSeconds = 120
): Promise<boolean> {
  try {
    await ensureConnected(redis);
    const current = await redis.incr(slotKey);
    await redis.expire(slotKey, ttlSeconds);
    if (current > maxConcurrent) {
      await redis.decr(slotKey).catch(() => undefined);
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export async function refreshSseConnectionSlot(
  redis: Redis,
  slotKey: string,
  ttlSeconds = 120
): Promise<void> {
  try {
    await redis.expire(slotKey, ttlSeconds);
  } catch {
    // ignore
  }
}

export async function releaseSseConnectionSlot(
  redis: Redis,
  slotKey: string
): Promise<void> {
  try {
    const remaining = await redis.decr(slotKey);
    if (remaining <= 0) {
      await redis.del(slotKey);
    }
  } catch {
    // ignore
  }
}
