import { z } from "zod";
import {
  DiscussionError,
  editTopic,
  getDiscussionDeps,
  getPublicTopicByPublicId,
} from "@/modules/discussion";
import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  parseJsonBody,
  readSessionTokenFromRequest,
  requireVerifiedMember,
} from "../../auth/_lib";

export const dynamic = "force-dynamic";

const editTopicSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  bodyMarkdown: z.string().min(1, "请输入正文内容").max(50_000),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const { publicId } = await context.params;
  const rawToken = readSessionTokenFromRequest(request);
  const access = rawToken
    ? await resolveViewerAccess(getIdentityDeps(), rawToken)
    : ({ state: "anonymous" } as const);
  const viewer =
    access.state === "verified"
      ? {
          accountId: access.auth.accountId,
          role: access.auth.user.role,
          trustLevel: access.auth.user.trustLevel,
        }
      : null;

  const topic = await getPublicTopicByPublicId(getDb(), decodeURIComponent(publicId), viewer);
  if (!topic) {
    return jsonNoStore(
      { error: { code: "TOPIC_NOT_FOUND", message: "Topic 不存在或已隐藏" } },
      { status: 404 }
    );
  }
  return jsonNoStore({ topic }, { status: 200 });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, editTopicSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;

  try {
    const updated = await editTopic(getDiscussionDeps(), {
      topicPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      actorTrustLevel: authRes.auth.user.trustLevel,
      title: parsed.data.title,
      bodyMarkdown: parsed.data.bodyMarkdown,
    });
    return jsonNoStore({ ok: true, topic: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "编辑 Topic 失败" } },
      { status: 500 }
    );
  }
}
