import { DiscussionError, getDiscussionDeps, withdrawTopic } from "@/modules/discussion";
import { jsonNoStore } from "@/shared/security";
import { enforceCsrf, requireVerifiedMember } from "../../../auth/_lib";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId } = await context.params;

  try {
    const res = await withdrawTopic(getDiscussionDeps(), {
      topicPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
    });
    return jsonNoStore({ ok: true, ...res }, { status: 200 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "撤回 Topic 失败" } },
      { status: 500 }
    );
  }
}
