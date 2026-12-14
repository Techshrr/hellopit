import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import {
  getUpdateOverview,
  getUpdaterDeps,
  updateChannelSettings,
} from "@/modules/updater";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdmin, requireVerifiedAdminReauthenticated } from "../../_lib";
import { handleUpdateRouteError } from "../_lib";

export const dynamic = "force-dynamic";

const settingsSchema = z.object({
  channel: z.enum(["stable", "preview"]).optional(),
  autoCheckEnabled: z.boolean().optional(),
  checkIntervalHours: z.coerce.number().int().min(1).max(168).optional(),
  manifestUrl: z.string().trim().max(1024).optional(),
  confirmPreviewChannel: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, settingsSchema);
  if ("response" in parsed) return parsed.response;

  const isPreviewSwitch = parsed.data.channel === "preview";
  const guard = isPreviewSwitch
    ? await requireVerifiedAdminReauthenticated(request)
    : await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const deps = getUpdaterDeps();
    await updateChannelSettings(deps.db, {
      ...parsed.data,
      actorAccountId: guard.actor.accountId,
    });

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "system_update_settings_change",
      targetType: "config",
      targetPublicId: "update_center",
      afterState: JSON.stringify({
        channel: parsed.data.channel,
        autoCheckEnabled: parsed.data.autoCheckEnabled,
        checkIntervalHours: parsed.data.checkIntervalHours,
      }),
      reason: "管理员调整在线更新通道与检查配置",
    });

    const overview = await getUpdateOverview(deps.db);
    return jsonNoStore({ ok: true, overview }, { status: 200 });
  } catch (error) {
    return handleUpdateRouteError(error, "更新系统更新通道配置失败");
  }
}
