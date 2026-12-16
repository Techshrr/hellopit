import { z } from "zod";
import {
  getIdentityDeps,
  resolveViewerAccess,
  updateAccountPreferences,
} from "@/modules/identity";
import { DEFAULT_LOCALE, parseStrictSupportedLocale } from "@/shared/i18n";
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

  const requested = parseStrictSupportedLocale(parsed.data.locale);
  if (!requested) {
    return jsonNoStore(
      {
        error: {
          code: "INVALID_LOCALE",
          message: "当前版本仅支持简体中文界面（zh-CN）",
        },
      },
      { status: 400 }
    );
  }

  // 第一阶段全站界面统一固定为简体中文 zh-CN，不允许切换到英文界面
  const effectiveLocale = DEFAULT_LOCALE;

  try {
    const rawToken = readSessionTokenFromRequest(request);
    const deps = getIdentityDeps();
    const access = await resolveViewerAccess(deps, rawToken);
    if (access.state === "verified") {
      await updateAccountPreferences(deps, access.auth.accountId, {
        locale: effectiveLocale,
      });
    }

    const response = jsonNoStore({ ok: true, locale: effectiveLocale }, { status: 200 });
    setLocaleCookie(response, effectiveLocale);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
