import { listTopics } from "@/modules/discussion";
import { getPublicMerchantProfile } from "@/modules/merchant";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const { publicId } = await context.params;
  const key = decodeURIComponent(publicId);
  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const pageSize = Math.min(50, Math.max(1, Number(searchParams.get("pageSize") ?? "20") || 20));
  const db = getDb();

  try {
    const merchant = await getPublicMerchantProfile(db, key);
    const topics = await listTopics(db, {
      sort: "latest",
      merchantPublicIdOrSlug: merchant.publicId,
      page,
      pageSize,
    });
    return jsonNoStore({ merchant, ...topics }, { status: 200 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
