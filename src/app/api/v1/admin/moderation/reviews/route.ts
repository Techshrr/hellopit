import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { adminListGovernanceTradeReviews } from "@/modules/marketplace";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const { searchParams } = new URL(request.url);
  const rawLimit = Number(searchParams.get("limit") ?? "30");
  const limit = Number.isFinite(rawLimit) ? rawLimit : 30;

  try {
    const reviews = await adminListGovernanceTradeReviews(getDb(), limit);
    return jsonNoStore({ reviews }, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}
