import { z } from "zod";
import { DiscussionError, editReply, getDiscussionDeps } from "@/modules/discussion";
import { jsonNoStore } from "@/shared/security";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "../../auth/_lib";

export const dynamic = "force-dynamic";

const editReplySchema = z.object({
  bodyMarkdown: z.string().min(1, "请输入回复内容").max(20_000),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, editReplySchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;

  try {
    const updated = await editReply(getDiscussionDeps(), {
      replyPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      actorTrustLevel: authRes.auth.user.trustLevel,
      bodyMarkdown: parsed.data.bodyMarkdown,
    });
    return jsonNoStore({ ok: true, reply: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "编辑回复失败" } },
      { status: 500 }
    );
  }
}
