import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  readSessionTokenFromRequest,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import {
  getMerchantReputationPublicSummary,
  listMerchantPublicReviews,
} from "@/modules/marketplace";
import {
  getActiveMembership,
  getMerchantByPublicIdOrSlug,
  getMerchantDeps,
  getPublicMerchantProfile,
  updateMerchantPublicProfile,
} from "@/modules/merchant";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../_lib";

export const dynamic = "force-dynamic";

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(100).optional(),
  bio: z.string().max(2000).optional(),
  publicWebsiteUrl: z.string().trim().url().max(255).nullable().optional(),
  publicSupportUrl: z.string().trim().url().max(255).nullable().optional(),
  publicContactInfo: z.string().max(500).optional(),
  showPublicContactInfo: z.boolean().optional(),
});

/**
 * 公开读取商家信息（支持匿名访客与已登录成员，零泄露 legalName 与私有证件）。
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const { publicId } = await context.params;
  const key = decodeURIComponent(publicId);
  const db = getDb();

  try {
    const [profile, rawRow] = await Promise.all([
      getPublicMerchantProfile(db, key),
      getMerchantByPublicIdOrSlug(db, key),
    ]);
    const [reputationSummary, recentReviews] = await Promise.all([
      getMerchantReputationPublicSummary(db, rawRow.id),
      listMerchantPublicReviews(db, rawRow.id, 20),
    ]);

    const rawToken = readSessionTokenFromRequest(request);
    let viewerRole: string | null = null;
    if (rawToken) {
      const access = await resolveViewerAccess(getIdentityDeps(), rawToken).catch(() => ({
        state: "anonymous" as const,
      }));
      if (access.state === "verified") {
        const mem = await getActiveMembership(db, rawRow.id, access.auth.accountId);
        viewerRole = mem?.role ?? null;
      }
    }

    return jsonNoStore(
      {
        merchant: {
          ...profile,
          reputationSummary,
          recentReviews,
          ...(viewerRole ? { viewerRole } : {}),
        },
      },
      { status: 200 }
    );
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, updateProfileSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const merchant = await updateMerchantPublicProfile(getMerchantDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      ...parsed.data,
    });
    return jsonNoStore({ ok: true, merchant }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
