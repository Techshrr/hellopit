import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import { adminListPrivacyRequests } from "@/modules/legal";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const requests = await adminListPrivacyRequests(getDb(), 100);
    return jsonNoStore({ requests }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
