import { getPublicTopicByPublicId } from "@/modules/discussion";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const { publicId } = await context.params;
  const topic = await getPublicTopicByPublicId(getDb(), decodeURIComponent(publicId));
  if (!topic) {
    return jsonNoStore(
      { error: { code: "TOPIC_NOT_FOUND", message: "Topic 不存在或已隐藏" } },
      { status: 404 }
    );
  }
  return jsonNoStore({ topic }, { status: 200 });
}
