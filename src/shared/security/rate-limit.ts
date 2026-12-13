import type Redis from "ioredis";

export interface RateLimitRule {
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
}

const SLIDING_FIXED_WINDOW_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call("TTL", KEYS[1])
if ttl < 0 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

/**
 * 基于 Redis 原子 Lua 脚本执行的固定窗口限流器。
 */
export async function consumeRateLimit(
  redis: Redis,
  key: string,
  rule: RateLimitRule
): Promise<RateLimitResult> {
  const fullKey = `rl:${key}`;
  const raw = (await redis.eval(
    SLIDING_FIXED_WINDOW_LUA,
    1,
    fullKey,
    String(rule.windowSeconds)
  )) as [number | string, number | string];

  const count = Number(raw[0]);
  const retryAfterSeconds = Math.max(1, Number(raw[1]));
  const allowed = count <= rule.limit;
  const remaining = Math.max(0, rule.limit - count);

  return {
    allowed,
    count,
    remaining,
    retryAfterSeconds,
  };
}

/**
 * 基于 Redis SET NX EX 的发信与重发冷却锁。
 */
export async function acquireCooldown(
  redis: Redis,
  key: string,
  cooldownSeconds: number
): Promise<{ acquired: boolean; retryAfterSeconds: number }> {
  const fullKey = `cooldown:${key}`;
  const ok = await redis.set(fullKey, "1", "EX", cooldownSeconds, "NX");
  if (ok === "OK") {
    return { acquired: true, retryAfterSeconds: 0 };
  }
  const ttl = await redis.ttl(fullKey);
  return {
    acquired: false,
    retryAfterSeconds: Math.max(1, ttl),
  };
}
