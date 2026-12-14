import { z } from "zod";
import {
  getIdentityDeps,
  resolveViewerAccess,
  updateAccountPreferences,
} from "@/modules/identity";
import { parseStrictSupportedLocale } from "@/shared/i18n";
import { jsonNoStore, setLocaleCookie } from "@/shared/security";
import {
  enforceCsrf,
  handleAuthRouteError,
  parseJsonBody,
  readSessionTokenFromRequest,
} from "../auth/_lib";

export const dynamic = "force-dynamic";

const switchLocaleSchema = z.object({
  locale: z.string().min(1),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, switchLocaleSchema);
  if ("response" in parsed) return parsed.response;

  const locale = parseStrictSupportedLocale(parsed.data.locale);
  if (!locale) {
    return jsonNoStore(
      {
        error: {
          code: "INVALID_LOCALE",
          message: "不支持的语言选项，当前仅支持 zh-CN 与 en",
        },
      },
      { status: 400 }
    );
  }

  try {
    const rawToken = readSessionTokenFromRequest(request);
    const deps = getIdentityDeps();
    const access = await resolveViewerAccess(deps, rawToken);
    if (access.state === "verified") {
      await updateAccountPreferences(deps, access.auth.accountId, { locale });
    }

    const response = jsonNoStore({ ok: true, locale }, { status: 200 });
    setLocaleCookie(response, locale);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
