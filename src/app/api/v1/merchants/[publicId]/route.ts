import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  assertMerchantRole,
  getMerchantDeps,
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

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId } = await context.params;
  try {
    const { merchant, membership } = await assertMerchantRole(getDb(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      accountId: authRes.auth.accountId,
      allowedRoles: ["owner", "trade_manager", "editor"],
    });
    return jsonNoStore(
      {
        merchant: {
          publicId: merchant.publicId,
          merchantType: merchant.merchantType,
          operatingStatus: merchant.operatingStatus,
          displayName: merchant.displayName,
          slug: merchant.slug,
          bio: merchant.bio,
          viewerRole: membership.role,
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
