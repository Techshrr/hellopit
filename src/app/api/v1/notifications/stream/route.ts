import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import {
  topicRepliesChannel,
  userNotificationChannel,
  type NotificationStreamSignal,
} from "@/modules/notification";
import { createRedisClient } from "@/shared/redis";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authResult = await requireVerifiedMember(request);
  if ("response" in authResult) return authResult.response;

  const url = new URL(request.url);
  const topicPublicId = url.searchParams.get("topicPublicId")?.trim() || null;
  const accountId = authResult.auth.accountId;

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
      const sendFrame = (eventName: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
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
        const channels = [userNotificationChannel(accountId)];
        if (topicPublicId) {
          channels.push(topicRepliesChannel(topicPublicId));
        }

        subscriber.on("message", (_channel, rawMessage) => {
          try {
            const parsed = JSON.parse(rawMessage) as NotificationStreamSignal;
            sendFrame(parsed.kind, parsed);
          } catch {
            // ignore malformed signal
          }
        });

        await subscriber.subscribe(...channels);
        sendFrame("connected", { ok: true });

        heartbeatTimer = setInterval(() => {
          if (closed) return;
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
