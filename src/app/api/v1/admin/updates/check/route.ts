import { enforceCsrf } from "@/app/api/v1/auth/_lib";
import { checkForUpdates, getUpdaterDeps } from "@/modules/updater";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdmin } from "../../_lib";
import { handleUpdateRouteError } from "../_lib";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const result = await checkForUpdates(getUpdaterDeps(), {
      trigger: "manual",
      actorAccountId: guard.actor.accountId,
      force: true,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleUpdateRouteError(error, "手动检测更新失败");
  }
}
