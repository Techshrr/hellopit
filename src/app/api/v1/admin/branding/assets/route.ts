import { revalidatePath } from "next/cache";
import { enforceCsrf } from "@/app/api/v1/auth/_lib";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import {
  BrandAssetError,
  getPublicSiteBranding,
  isBrandAssetSlot,
  upsertBrandAsset,
} from "@/shared/branding";
import { getDb } from "@/shared/db";
import { getRedis } from "@/shared/redis";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const branding = await getPublicSiteBranding(getDb(), getRedis());
  return jsonNoStore({ branding }, { status: 200 });
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonNoStore(
      { error: { code: "INVALID_MULTIPART", message: "请求必须为合法的表单上传数据" } },
      { status: 400 }
    );
  }

  const slotRaw = formData.get("slot");
  const slot = typeof slotRaw === "string" ? slotRaw.trim() : "";
  if (!isBrandAssetSlot(slot)) {
    return jsonNoStore(
      { error: { code: "INVALID_BRAND_SLOT", message: "无效的品牌资产槽位" } },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
    return jsonNoStore(
      { error: { code: "MISSING_FILE", message: "请选择待上传的品牌图片文件" } },
      { status: 400 }
    );
  }

  const reasonRaw = formData.get("reason");
  const reason =
    typeof reasonRaw === "string" && reasonRaw.trim().length >= 2
      ? reasonRaw.trim().slice(0, 300)
      : `管理员更新网站品牌资产（${slot}）`;

  try {
    const db = getDb();
    const redis = getRedis();
    const previous = await getPublicSiteBranding(db, redis);
    const prevVersion = previous.assets[slot]?.version ?? "default";

    const buffer = new Uint8Array(await file.arrayBuffer());
    const result = await upsertBrandAsset({ db, redis }, { slot, buffer });

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "branding_asset_updated",
      targetType: "config",
      targetPublicId: `site.branding.${slot}`,
      beforeState: prevVersion,
      afterState: result.asset.version,
      reason,
    });

    revalidatePath("/", "layout");
    return jsonNoStore(result, { status: 201 });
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
