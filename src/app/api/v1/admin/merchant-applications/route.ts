import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { handleMerchantRouteError } from "@/app/api/v1/merchants/_lib";
import { adminListMerchantApplications } from "@/modules/merchant";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const applications = await adminListMerchantApplications(getDb(), 100);
    return jsonNoStore({ applications }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
