import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { getModerationDb, listMyReports } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleModerationRouteError } from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { searchParams } = new URL(request.url);
  const limitParam = Number(searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(limitParam) ? limitParam : 50;

  try {
    const items = await listMyReports(getModerationDb(), authRes.auth.accountId, {
      limit,
    });
    return jsonNoStore({ items }, { status: 200 });
  } catch (error) {
    return handleModerationRouteError(error);
  }
}
