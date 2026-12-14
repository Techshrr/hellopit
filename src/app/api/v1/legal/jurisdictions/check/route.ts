import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import { checkJurisdictionPolicy } from "@/modules/legal";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const countryCode = searchParams.get("countryCode") ?? "";

  try {
    const policy = await checkJurisdictionPolicy(getDb(), countryCode);
    return jsonNoStore({ policy }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
