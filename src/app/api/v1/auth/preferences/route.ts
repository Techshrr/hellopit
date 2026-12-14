import { z } from "zod";
import {
  getAccountPreferences,
  getIdentityDeps,
  updateAccountPreferences,
} from "@/modules/identity";
import { jsonNoStore, setLocaleCookie } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  parseJsonBody,
  requireVerifiedMember,
} from "../_lib";

export const dynamic = "force-dynamic";

const updatePreferencesSchema = z.object({
  locale: z.string().optional(),
  timeZone: z.string().optional(),
  residenceCountryCode: z.string().nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const authRes = await requireVerifiedMember(request);
    if ("response" in authRes) return authRes.response;

    const preferences = await getAccountPreferences(
      getIdentityDeps().db,
      authRes.auth.accountId
    );
    return jsonNoStore({ preferences }, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}

export async function PATCH(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, updatePreferencesSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const preferences = await updateAccountPreferences(
      getIdentityDeps(),
      authRes.auth.accountId,
      parsed.data
    );
    const response = jsonNoStore({ ok: true, preferences }, { status: 200 });
    setLocaleCookie(response, preferences.locale);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
