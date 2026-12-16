import Redis from "ioredis";
import { getEnv } from "../env";

export function createRedisClient(
  redisUrl: string = getEnv().REDIS_URL,
  options?: { keyPrefix?: string }
): Redis {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true,
    ...(options?.keyPrefix ? { keyPrefix: options.keyPrefix } : {}),
  });
  client.on("error", () => undefined);
  return client;
}

let sharedRedis: Redis | null = null;

export function getRedis(): Redis {
  if (!sharedRedis) {
    sharedRedis = createRedisClient();
  }
  return sharedRedis;
}

export async function checkRedisHealth(client: Redis = getRedis()): Promise<boolean> {
  try {
    if (client.status === "wait") {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === "PONG";
  } catch {
    return false;
  }
}

export async function closeSharedRedis(): Promise<void> {
  if (sharedRedis) {
    const client = sharedRedis;
    sharedRedis = null;
    if (client.status !== "end") {
      await client.quit().catch(() => {
        client.disconnect();
      });
    }
  }
}
