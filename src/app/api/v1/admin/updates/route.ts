import { getUpdateOverview, getUpdaterDeps } from "@/modules/updater";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdmin } from "../_lib";
import { handleUpdateRouteError } from "./_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const overview = await getUpdateOverview(getUpdaterDeps().db);
    return jsonNoStore({ ok: true, overview }, { status: 200 });
  } catch (error) {
    return handleUpdateRouteError(error, "获取系统更新概览失败");
  }
}
