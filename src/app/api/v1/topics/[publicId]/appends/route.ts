import { z } from "zod";
import { createAppend, DiscussionError, getDiscussionDeps } from "@/modules/discussion";
import { jsonNoStore } from "@/shared/security";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "../../../auth/_lib";
import { enforceLegalAcceptanceGate } from "../../../legal/_lib";

export const dynamic = "force-dynamic";

const appendSchema = z.object({
  bodyMarkdown: z.string().min(1, "请输入追加补充内容"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const legalError = await enforceLegalAcceptanceGate(
    authRes.auth.accountId,
    "community_write"
  );
  if (legalError) return legalError;

  const parsed = await parseJsonBody(request, appendSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;

  try {
    const append = await createAppend(getDiscussionDeps(), {
      targetType: "topic",
      targetPublicId: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      actorTrustLevel: authRes.auth.user.trustLevel,
      bodyMarkdown: parsed.data.bodyMarkdown,
    });
    return jsonNoStore({ ok: true, append }, { status: 201 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "追加 Append 失败" } },
      { status: 500 }
    );
  }
}
