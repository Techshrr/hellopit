import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { getUpdaterDeps, runUpdatePreflight } from "@/modules/updater";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdmin } from "../../_lib";
import { handleUpdateRouteError } from "../_lib";

export const dynamic = "force-dynamic";

const preflightSchema = z.object({
  targetVersion: z.string().trim().max(64).optional(),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, preflightSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const preflight = await runUpdatePreflight(getUpdaterDeps(), {
      targetVersion: parsed.data.targetVersion,
    });
    return jsonNoStore({ ok: true, preflight }, { status: 200 });
  } catch (error) {
    return handleUpdateRouteError(error, "执行在线升级预检失败");
  }
}
