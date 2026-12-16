import { createRedisClient, getRedis } from "@/shared/redis";
import {
  acquireSseConnectionSlot,
  publicGlobalChannel,
  publicNodeChannel,
  publicPinsChannel,
  publicTabChannel,
  publicTopicChannel,
  refreshSseConnectionSlot,
  releaseSseConnectionSlot,
  replayRealtimeEvents,
  type RealtimeEvent,
} from "@/shared/realtime";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const PUBLIC_SSE_LIMIT_PER_IP = 24;
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function parseSafeSegment(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return SAFE_SEGMENT_RE.test(trimmed) ? trimmed : null;
}

function extractClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return "127.0.0.1";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const tabSlug = parseSafeSegment(url.searchParams.get("tab"));
  const nodeSlug = parseSafeSegment(url.searchParams.get("node"));
  const topicPublicId = parseSafeSegment(url.searchParams.get("topicPublicId"));
  const lastEventId =
    request.headers.get("last-event-id")?.trim() ||
    url.searchParams.get("lastEventId")?.trim() ||
    null;

  const ip = extractClientIp(request);
  const slotKey = `hp:rt:conn:pub:${ip}`;
  const sharedRedis = getRedis();
  const allowed = await acquireSseConnectionSlot(sharedRedis, slotKey, PUBLIC_SSE_LIMIT_PER_IP);
  if (!allowed) {
    return jsonNoStore(
      { error: { code: "TOO_MANY_SSE_CONNECTIONS", message: "当前实时连接过多，请稍后再试" } },
      { status: 429 }
    );
  }

  const channels: string[] = [];
  if (topicPublicId) {
    channels.push(publicTopicChannel(topicPublicId));
  } else {
    channels.push(publicPinsChannel());
    if (nodeSlug) {
      channels.push(publicNodeChannel(nodeSlug));
    } else if (tabSlug) {
      channels.push(publicTabChannel(tabSlug));
    } else {
      channels.push(publicGlobalChannel());
    }
  }

  const subscriber = createRedisClient();
  const encoder = new TextEncoder();
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const cleanup = async () => {
    if (closed) return;
    closed = true;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    await releaseSseConnectionSlot(sharedRedis, slotKey);
    try {
      await subscriber.unsubscribe();
    } catch {
      // ignore
    }
    try {
      await subscriber.quit();
    } catch {
      subscriber.disconnect();
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const seenIds = new Set<string>();

      const sendFrame = (eventName: string, data: unknown, eventId?: string) => {
        if (closed) return;
        try {
          const idPrefix = eventId ? `id: ${eventId}\n` : "";
          controller.enqueue(
            encoder.encode(`${idPrefix}event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          void cleanup();
        }
      };

      const onAbort = () => {
        void cleanup().finally(() => {
          try {
            controller.close();
          } catch {
            // already closed
          }
        });
      };

      request.signal.addEventListener("abort", onAbort, { once: true });

      try {
        await subscriber.connect();

        let replaying = true;
        const pendingBuffer: RealtimeEvent[] = [];

        const dispatchEvent = (evt: RealtimeEvent) => {
          if (evt.id && seenIds.has(evt.id)) return;
          if (evt.id) {
            seenIds.add(evt.id);
            if (seenIds.size > 500) {
              const oldest = seenIds.values().next().value;
              if (oldest) seenIds.delete(oldest);
            }
          }
          sendFrame(evt.kind, evt, evt.id);
        };

        subscriber.on("message", (_channel, rawMessage) => {
          try {
            const evt = JSON.parse(rawMessage) as RealtimeEvent;
            if (replaying) {
              pendingBuffer.push(evt);
              return;
            }
            dispatchEvent(evt);
          } catch {
            // ignore malformed event
          }
        });

        await subscriber.subscribe(...channels);

        // 在完成 subscribe 后再回放 Last-Event-ID 期间遗漏事件，防止订阅/回放窗口丢包
        if (lastEventId) {
          const missed = await replayRealtimeEvents(sharedRedis, channels, lastEventId);
          for (const evt of missed) {
            dispatchEvent(evt);
          }
        }

        replaying = false;
        for (const evt of pendingBuffer) {
          dispatchEvent(evt);
        }
        pendingBuffer.length = 0;

        sendFrame("connected", { ok: true, channels });

        heartbeatTimer = setInterval(() => {
          if (closed) return;
          void refreshSseConnectionSlot(sharedRedis, slotKey);
          try {
            controller.enqueue(encoder.encode(": heartbeat\n\n"));
          } catch {
            void cleanup();
          }
        }, 15_000);
      } catch {
        await cleanup();
        try {
          controller.close();
        } catch {
          // ignore
        }
      }
    },
    cancel() {
      void cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
