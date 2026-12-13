import { getReplyByFloor } from "@/modules/discussion";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ publicId: string; floor: string }> }
) {
  const { publicId, floor: rawFloor } = await context.params;
  const floor = Number(rawFloor);

  if (!Number.isInteger(floor) || floor <= 0) {
    return jsonNoStore(
      { error: { code: "INVALID_FLOOR", message: "无效的楼层编号" } },
      { status: 400 }
    );
  }

  const reply = await getReplyByFloor(getDb(), {
    topicPublicId: decodeURIComponent(publicId),
    floor,
  });

  if (!reply) {
    return jsonNoStore(
      { error: { code: "REPLY_NOT_FOUND", message: "目标楼层不存在" } },
      { status: 404 }
    );
  }

  return jsonNoStore({ reply }, { status: 200 });
}
