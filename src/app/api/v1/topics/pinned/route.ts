import { readSessionTokenFromRequest } from "@/app/api/v1/auth/_lib";
import { listPinnedTopics } from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tabSlug = searchParams.get("tab")?.trim() || undefined;
  const nodeSlug = searchParams.get("node")?.trim() || undefined;

  const db = getDb();
  const rawToken = readSessionTokenFromRequest(request);
  const access = rawToken
    ? await resolveViewerAccess(getIdentityDeps(), rawToken)
    : ({ state: "anonymous" } as const);
  const excludeTopicIds =
    access.state === "verified"
      ? await listIgnoredTopicIds(db, access.auth.accountId)
      : undefined;

  const items = await listPinnedTopics(db, {
    tabSlug,
    nodeSlug,
    excludeTopicIds,
  });

  return jsonNoStore({ items }, { status: 200 });
}
