import { listPinnedTopics } from "@/modules/discussion";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdmin } from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const items = await listPinnedTopics(getDb(), { includeAllForAdmin: true });
  return jsonNoStore({ items }, { status: 200 });
}
