import { revalidatePath } from "next/cache";
import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import {
  BrandAssetError,
  getPublicSiteSettings,
  resetSiteSettings,
  upsertSiteSettings,
} from "@/shared/branding";
import { getDb } from "@/shared/db";
import { getRedis } from "@/shared/redis";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../../_lib";

export const dynamic = "force-dynamic";

const updateSiteSettingsSchema = z.object({
  siteName: z.string().trim().min(1, "网站名称不能为空").max(40, "网站名称不能超过 40 字符"),
  shortName: z.string().trim().min(1, "网站简称不能为空").max(20, "网站简称不能超过 20 字符"),
  tagline: z.string().trim().min(1, "网站副标题不能为空").max(120, "网站副标题不能超过 120 字符"),
  description: z.string().trim().min(1, "网站描述不能为空").max(320, "网站描述不能超过 320 字符"),
  copyright: z.string().trim().min(1, "版权信息不能为空").max(120, "版权信息不能超过 120 字符"),
  contactEmail: z.string().trim().max(160, "官方联系邮箱过长").optional().default(""),
  contactUrl: z.string().trim().max(240, "官方联系链接过长").optional().default(""),
  seoTitleTemplate: z
    .string()
    .trim()
    .min(1, "SEO 标题模板不能为空")
    .max(80, "SEO 标题模板不能超过 80 字符"),
  seoKeywords: z.string().trim().max(240, "SEO 关键词不能超过 240 字符").optional().default(""),
  seoDescription: z.string().trim().max(320, "SEO 描述不能超过 320 字符").optional().default(""),
  reason: z.string().trim().max(300).optional(),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const settings = await getPublicSiteSettings(getDb(), getRedis());
  return jsonNoStore({ settings }, { status: 200 });
}

export async function PATCH(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, updateSiteSettingsSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const db = getDb();
    const redis = getRedis();
    const before = await getPublicSiteSettings(db, redis);
    const { reason, ...payload } = parsed.data;
    const settings = await upsertSiteSettings({ db, redis }, payload);

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "site_settings_update",
      targetType: "config",
      targetPublicId: "site.settings",
      beforeState: before.siteName,
      afterState: settings.siteName,
      reason: reason && reason.length >= 2 ? reason : "管理员更新网站基本信息与 SEO 配置",
    });

    revalidatePath("/", "layout");
    return jsonNoStore({ settings }, { status: 200 });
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

export async function DELETE(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const db = getDb();
    const redis = getRedis();
    const before = await getPublicSiteSettings(db, redis);
    const settings = await resetSiteSettings({ db, redis });

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "site_settings_reset",
      targetType: "config",
      targetPublicId: "site.settings",
      beforeState: before.siteName,
      afterState: settings.siteName,
      reason: "管理员恢复网站基本信息为系统默认配置",
    });

    revalidatePath("/", "layout");
    return jsonNoStore({ settings }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}
