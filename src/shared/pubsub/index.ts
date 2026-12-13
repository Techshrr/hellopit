import Redis from "ioredis";
import { getEnv } from "../env";
import { createLogger } from "../logger";

const logger = createLogger("redis-pubsub");

// 领域约束：Redis Pub/Sub 仅用于瞬时事件扇出（如通知角标与 SSE 提示），严禁作为持久事件存储。
export interface PubSubClient {
  publish(channel: string, payload: unknown): Promise<number>;
  subscribe(channel: string, handler: (payload: string) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export function createPubSubClient(redisUrl: string = getEnv().REDIS_URL): PubSubClient {
  const pub = new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
  const sub = new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
  const handlers = new Map<string, Set<(payload: string) => void>>();
  let listenerBound = false;

  const ensureSubListener = async () => {
    if (sub.status === "wait") {
      await sub.connect();
    }
    if (!listenerBound) {
      listenerBound = true;
      sub.on("message", (channel, message) => {
        const set = handlers.get(channel);
        if (!set) return;
        for (const fn of set) {
          try {
            fn(message);
          } catch (error) {
            logger.error("PubSub message handler threw error", {
              channel,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
      });
    }
  };

  return {
    async publish(channel, payload) {
      if (pub.status === "wait") {
        await pub.connect();
      }
      const serialized = typeof payload === "string" ? payload : JSON.stringify(payload);
      return pub.publish(channel, serialized);
    },

    async subscribe(channel, handler) {
      await ensureSubListener();
      let set = handlers.get(channel);
      if (!set) {
        set = new Set();
        handlers.set(channel, set);
        await sub.subscribe(channel);
      }
      set.add(handler);

      return async () => {
        const current = handlers.get(channel);
        if (!current) return;
        current.delete(handler);
        if (current.size === 0) {
          handlers.delete(channel);
          if (sub.status === "ready") {
            await sub.unsubscribe(channel);
          }
        }
      };
    },

    async close() {
      handlers.clear();
      await Promise.all([
        pub.status !== "end"
          ? pub.quit().catch(() => pub.disconnect())
          : Promise.resolve(),
        sub.status !== "end"
          ? sub.quit().catch(() => sub.disconnect())
          : Promise.resolve(),
      ]);
    },
  };
}
