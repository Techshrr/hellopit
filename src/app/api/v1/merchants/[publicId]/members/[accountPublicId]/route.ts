import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getMerchantDeps,
  revokeMerchantMember,
  updateMerchantMemberRole,
} from "@/modules/merchant";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../../_lib";

export const dynamic = "force-dynamic";

const patchRoleSchema = z.object({
  role: z.enum(["trade_manager", "editor"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ publicId: string; accountPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, patchRoleSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId, accountPublicId } = await context.params;
  try {
    const result = await updateMerchantMemberRole(getMerchantDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      targetAccountPublicId: decodeURIComponent(accountPublicId),
      nextRole: parsed.data.role,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ publicId: string; accountPublicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId, accountPublicId } = await context.params;
  try {
    const result = await revokeMerchantMember(getMerchantDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      targetAccountPublicId: decodeURIComponent(accountPublicId),
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
