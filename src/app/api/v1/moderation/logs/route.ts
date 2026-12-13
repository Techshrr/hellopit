import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { getModerationDb, listModerationLogs } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleModerationRouteError } from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { searchParams } = new URL(request.url);
  const targetType = searchParams.get("targetType")?.trim() || undefined;
  const targetPublicId = searchParams.get("targetPublicId")?.trim() || undefined;
  const action = searchParams.get("action")?.trim() || undefined;

  try {
    const items = await listModerationLogs(
      getModerationDb(),
      {
        accountId: authRes.auth.accountId,
        role: authRes.auth.user.role,
      },
      { targetType, targetPublicId, action }
    );
    return jsonNoStore({ items }, { status: 200 });
  } catch (error) {
    return handleModerationRouteError(error);
  }
}
