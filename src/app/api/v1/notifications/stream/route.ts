import { readSessionTokenFromRequest, requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import { listTradeAuthorizedMerchantIdsForAccount } from "@/modules/merchant";
import {
  topicRepliesChannel,
  userNotificationChannel,
  type NotificationStreamSignal,
} from "@/modules/notification";
import { getDb } from "@/shared/db";
import { createRedisClient, getRedis } from "@/shared/redis";
import {
  acquireSseConnectionSlot,
  privateAdminChannel,
  privateMerchantChannel,
  privateUserChannel,
  refreshSseConnectionSlot,
  releaseSseConnectionSlot,
  replayRealtimeEvents,
  type RealtimeEvent,
} from "@/shared/realtime";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const PRIVATE_SSE_LIMIT_PER_ACCOUNT = 12;

export async function GET(request: Request) {
  const authResult = await requireVerifiedMember(request);
  if ("response" in authResult) return authResult.response;

  const url = new URL(request.url);
  const topicPublicId = url.searchParams.get("topicPublicId")?.trim() || null;
  const includeAdmin = url.searchParams.get("includeAdmin") === "1";
  const lastEventId =
    request.headers.get("last-event-id")?.trim() ||
    url.searchParams.get("lastEventId")?.trim() ||
    null;

  const accountId = authResult.auth.accountId;
  const role = authResult.auth.user.role;
  const rawToken = readSessionTokenFromRequest(request);
  const db = getDb();

  const sharedRedis = getRedis();
  const slotKey = `hp:rt:conn:user:${accountId}`;
  const allowed = await acquireSseConnectionSlot(
    sharedRedis,
    slotKey,
    PRIVATE_SSE_LIMIT_PER_ACCOUNT
  );
  if (!allowed) {
    return jsonNoStore(
      { error: { code: "TOO_MANY_SSE_CONNECTIONS", message: "当前实时通知连接数已达上限" } },
      { status: 429 }
    );
  }

  // 解析已授权的商家交易实时频道（仅限非 editor 的在职成员）
  const authorizedMerchantIds = await listTradeAuthorizedMerchantIdsForAccount(db, accountId).catch(
    () => []
  );
  const activeMerchantIds = new Set(authorizedMerchantIds);

  const channels = [
    userNotificationChannel(accountId),
    privateUserChannel(accountId),
    ...Array.from(activeMerchantIds).map((mId) => privateMerchantChannel(mId)),
  ];
  if (topicPublicId) {
    channels.push(topicRepliesChannel(topicPublicId));
  }
  if (includeAdmin && (role === "admin" || role === "moderator")) {
    channels.push(privateAdminChannel());
  }

  const subscriber = createRedisClient();
  const encoder = new TextEncoder();

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let reverifyTimer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const cleanup = async () => {
    if (closed) return;
    closed = true;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (reverifyTimer) {
      clearInterval(reverifyTimer);
      reverifyTimer = null;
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

      const closeWithRevoke = (reason: string) => {
        sendFrame("session.revoked", {
          id: `revoked-${Date.now()}`,
          kind: "session.revoked",
          scope: `user:${accountId}`,
          ts: Date.now(),
          payload: { reason },
        });
        void cleanup().finally(() => {
          try {
            controller.close();
          } catch {
            // ignore
          }
        });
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
        const pendingBuffer: Array<RealtimeEvent | NotificationStreamSignal> = [];

        const dispatchSignal = (parsed: RealtimeEvent | NotificationStreamSignal) => {
          if ("id" in parsed && typeof parsed.id === "string") {
            if (parsed.kind === "session.revoked") {
              closeWithRevoke("revoked_signal");
              return;
            }
            if (seenIds.has(parsed.id)) return;
            seenIds.add(parsed.id);
            if (seenIds.size > 500) {
              const oldest = seenIds.values().next().value;
              if (oldest) seenIds.delete(oldest);
            }
            sendFrame(parsed.kind, parsed, parsed.id);
            return;
          }
          // 向后兼容旧版 NotificationStreamSignal（notification / topic_reply）
          sendFrame(parsed.kind, parsed);
        };

        subscriber.on("message", (_channel, rawMessage) => {
          try {
            const parsed = JSON.parse(rawMessage) as
              | RealtimeEvent
              | NotificationStreamSignal;
            if (replaying) {
              pendingBuffer.push(parsed);
              return;
            }
            dispatchSignal(parsed);
          } catch {
            // ignore malformed signal
          }
        });

        await subscriber.subscribe(...channels);

        // 按 Last-Event-ID 从环形缓存回放错过的私有实时事件（显式忽略 session.revoked）
        if (lastEventId) {
          const missed = await replayRealtimeEvents(sharedRedis, channels, lastEventId);
          for (const evt of missed) {
            if (evt.kind === "session.revoked") continue;
            dispatchSignal(evt);
          }
        }

        replaying = false;
        for (const buffered of pendingBuffer) {
          dispatchSignal(buffered);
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

        // 长连接周期性复核账户登录态与商家授权，确保撤权/封禁后立即停止推送
        reverifyTimer = setInterval(() => {
          if (closed || !rawToken) return;
          void (async () => {
            try {
              const latestAccess = await resolveViewerAccess(getIdentityDeps(), rawToken);
              if (latestAccess.state !== "verified") {
                closeWithRevoke("session_invalid");
                return;
              }
              if (includeAdmin && latestAccess.auth.user.role !== "admin" && latestAccess.auth.user.role !== "moderator") {
                closeWithRevoke("role_revoked");
                return;
              }
              if (activeMerchantIds.size > 0) {
                const currentMerchants = await listTradeAuthorizedMerchantIdsForAccount(
                  db,
                  accountId
                ).catch(() => []);
                const currentSet = new Set(currentMerchants);
                const revoked = Array.from(activeMerchantIds).filter((id) => !currentSet.has(id));
                if (revoked.length > 0) {
                  for (const mId of revoked) {
                    activeMerchantIds.delete(mId);
                    await subscriber.unsubscribe(privateMerchantChannel(mId)).catch(() => undefined);
                    sendFrame("merchant.updated", {
                      id: `m-revoked-${Date.now()}-${mId}`,
                      kind: "merchant.updated",
                      scope: `merchant:${mId}`,
                      ts: Date.now(),
                      payload: { merchantId: mId, membershipRevoked: true },
                    });
                  }
                }
              }
            } catch {
              // 瞬时查询错误忽略，下一周期继续复核
            }
          })();
        }, 25_000);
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
