import { getIdentityDeps, getSystemInitializationStatus } from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import { handleAuthRouteError } from "../../auth/_lib";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const deps = getIdentityDeps();
    const status = await getSystemInitializationStatus(deps.db, deps.clock);
    return jsonNoStore(status, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
