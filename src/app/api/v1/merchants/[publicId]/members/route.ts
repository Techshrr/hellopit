import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getMerchantDeps,
  inviteMerchantMember,
  listMerchantMembers,
} from "@/modules/merchant";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

const inviteSchema = z.object({
  invitedEmail: z.string().trim().email().max(320),
  role: z.enum(["trade_manager", "editor"]),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId } = await context.params;
  try {
    const members = await listMerchantMembers(
      getDb(),
      decodeURIComponent(publicId),
      authRes.auth.accountId
    );
    return jsonNoStore({ members }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, inviteSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;
  try {
    const result = await inviteMerchantMember(getMerchantDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      actorUsername: authRes.auth.user.username,
      invitedEmail: parsed.data.invitedEmail,
      role: parsed.data.role,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
