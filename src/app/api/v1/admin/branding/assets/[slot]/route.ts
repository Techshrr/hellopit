import { revalidatePath } from "next/cache";
import { enforceCsrf } from "@/app/api/v1/auth/_lib";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import {
  BrandAssetError,
  getPublicSiteBranding,
  isBrandAssetSlot,
  resetBrandAsset,
} from "@/shared/branding";
import { getDb } from "@/shared/db";
import { getRedis } from "@/shared/redis";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../../../_lib";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ slot: string }> }
) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const { slot } = await context.params;
  if (!isBrandAssetSlot(slot)) {
    return jsonNoStore(
      { error: { code: "INVALID_BRAND_SLOT", message: "无效的品牌资产槽位" } },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const redis = getRedis();
    const previous = await getPublicSiteBranding(db, redis);
    const prevVersion = previous.assets[slot]?.version ?? "default";

    const branding = await resetBrandAsset({ db, redis }, slot);

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "branding_asset_reset",
      targetType: "config",
      targetPublicId: `site.branding.${slot}`,
      beforeState: prevVersion,
      afterState: "default",
      reason: `管理员恢复默认网站品牌资产（${slot}）`,
    });

    revalidatePath("/", "layout");
    return jsonNoStore({ branding }, { status: 200 });
  } catch (error) {
    if (error instanceof BrandAssetError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return handleAdminRouteError(error);
  }
}
