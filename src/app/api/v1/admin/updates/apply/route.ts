import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import {
  getUpdateOverview,
  getUpdaterDeps,
  requestSystemUpdate,
} from "@/modules/updater";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdminReauthenticated } from "../../_lib";
import { handleUpdateRouteError } from "../_lib";

export const dynamic = "force-dynamic";

const applySchema = z.object({
  targetVersion: z.string().trim().min(1, "请指定要升级的目标版本").max(64),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdminReauthenticated(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, applySchema);
  if ("response" in parsed) return parsed.response;

  try {
    const deps = getUpdaterDeps();
    const run = await requestSystemUpdate(deps, {
      actorAccountId: guard.actor.accountId,
      targetVersion: parsed.data.targetVersion,
      reason: parsed.data.reason,
    });

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "system_update_apply_queued",
      targetType: "config",
      targetPublicId: run.publicId,
      beforeState: run.fromVersion,
      afterState: run.toVersion,
      reason: parsed.data.reason?.trim() || "管理员触发后台在线升级",
    });

    const overview = await getUpdateOverview(deps.db);
    return jsonNoStore({ ok: true, run, overview }, { status: 202 });
  } catch (error) {
    return handleUpdateRouteError(error, "触发在线升级入队失败");
  }
}
