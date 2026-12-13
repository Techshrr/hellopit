import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import {
  listNotifications,
  type NotificationType,
} from "@/modules/notification";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES: ReadonlySet<string> = new Set([
  "reply",
  "mention",
  "watch_reply",
  "upvote_aggregate",
  "system",
]);

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

export async function GET(request: Request) {
  const authResult = await requireVerifiedMember(request);
  if ("response" in authResult) return authResult.response;

  const { searchParams } = new URL(request.url);
  const afterId = parsePositiveInt(searchParams.get("afterId"));
  const limit = parsePositiveInt(searchParams.get("limit")) ?? 30;
  const unreadOnly = searchParams.get("unreadOnly") === "true";
  const rawType = searchParams.get("type")?.trim();
  const type =
    rawType && ALLOWED_TYPES.has(rawType)
      ? (rawType as NotificationType)
      : undefined;

  const data = await listNotifications(getDb(), authResult.auth.accountId, {
    afterId,
    unreadOnly,
    type,
    limit,
  });

  return jsonNoStore(data, { status: 200 });
}
