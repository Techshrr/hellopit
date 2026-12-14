import { readSessionTokenFromRequest } from "@/app/api/v1/auth/_lib";
import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import { getPublicLegalDocumentBySlug } from "@/modules/legal";
import { getDb } from "@/shared/db";
import { LOCALE_COOKIE_NAME, negotiateRequestLocale } from "@/shared/i18n";
import { jsonNoStore, parseCookieHeader } from "@/shared/security";
import { handleLegalRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const { searchParams } = new URL(request.url);
  const queryLocale = searchParams.get("locale");

  const rawToken = readSessionTokenFromRequest(request);
  const access = rawToken
    ? await resolveViewerAccess(getIdentityDeps(), rawToken).catch(() => ({
        state: "anonymous" as const,
      }))
    : ({ state: "anonymous" as const });

  const cookieLocale = parseCookieHeader(
    request.headers.get("cookie"),
    LOCALE_COOKIE_NAME
  );
  const negotiatedLocale = negotiateRequestLocale({
    accountLocale: access.state === "verified" ? access.auth.user.locale : null,
    cookieLocale,
  });
  const locale = queryLocale ?? negotiatedLocale;

  try {
    const document = await getPublicLegalDocumentBySlug(
      getDb(),
      decodeURIComponent(slug),
      {
        locale,
        accountId: access.state === "verified" ? access.auth.accountId : null,
      }
    );
    return jsonNoStore({ document }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
