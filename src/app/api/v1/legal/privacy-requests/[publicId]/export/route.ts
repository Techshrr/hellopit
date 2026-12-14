import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import { downloadPrivacyExportBundle, getLegalPrivacyDeps } from "@/modules/legal";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  const { publicId } = await context.params;
  const deps = getLegalPrivacyDeps();

  try {
    const result = await downloadPrivacyExportBundle(deps, {
      accountId: authRes.auth.accountId,
      sessionPublicId: authRes.auth.sessionPublicId,
      requestPublicId: decodeURIComponent(publicId),
    });
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
