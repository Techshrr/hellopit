import { z } from "zod";
import { getAccountBio, getIdentityDeps, updateAccountBio } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  parseJsonBody,
  requireVerifiedMember,
} from "../_lib";

export const dynamic = "force-dynamic";

const updateProfileSchema = z.object({
  bio: z.string().max(500, "个人简介长度不能超过 280 个字符"),
});

export async function GET(request: Request) {
  try {
    const authRes = await requireVerifiedMember(request);
    if ("response" in authRes) return authRes.response;

    const bio = await getAccountBio(getIdentityDeps().db, authRes.auth.accountId);
    return jsonNoStore({ profile: { bio } }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}

export async function PATCH(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, updateProfileSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const updated = await updateAccountBio(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      bio: parsed.data.bio,
    });
    return jsonNoStore({ ok: true, profile: updated }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
